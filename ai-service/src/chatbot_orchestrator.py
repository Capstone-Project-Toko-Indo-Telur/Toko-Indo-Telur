"""End-to-end chatbot orchestrator tying intent, product lookup, and reply generation."""

from __future__ import annotations

import logging

from typing import Any, Sequence

from langchain_core.messages import BaseMessage

from src.backend_client import BackendClient, BackendClientError, load_sample_products
from src.config import Settings, settings as default_settings
from src.conversation_memory import ConversationMemoryStore
from src.generative_service import GenerativeReplyService
from src.intent_service import IntentService
from src.product_matcher import build_matched_product_info, match_product
from src.schemas import (
    ChatbotRespondData,
    ChatbotRespondRequest,
    DataSource,
    MatchedProductInfo,
    ProductItem,
    QueryStatus,
    SuggestReplyData,
    SuggestReplyRequest,
)

logger = logging.getLogger(__name__)


class ChatbotOrchestrator:
    """Orchestrates intent classification, read-only catalog lookup, and guarded reply generation."""

    def __init__(
        self,
        intent_service: IntentService,
        backend_client: BackendClient,
        generative_service: GenerativeReplyService,
        app_settings: Settings | None = None,
        memory_store: ConversationMemoryStore | None = None,
    ) -> None:
        self.intent_service = intent_service
        self.backend_client = backend_client
        self.generative_service = generative_service
        self.settings = app_settings or default_settings
        self.memory_store = memory_store or ConversationMemoryStore(
            max_messages=self.settings.CHAT_HISTORY_MAX_MESSAGES,
            session_ttl_seconds=self.settings.CHAT_SESSION_TTL_SECONDS,
            max_sessions=self.settings.CHAT_MAX_SESSIONS,
        )

    def _resolve_context_product(
        self,
        previous_product: MatchedProductInfo | None,
        products: list[ProductItem],
    ) -> MatchedProductInfo | None:
        """Re-verify a previously discussed product against the live catalog (never stale data)."""
        if previous_product is None or not products:
            return None

        active_products = [p for p in products if p.is_active]
        for item in active_products:
            if previous_product.sku and item.sku and item.sku == previous_product.sku:
                return build_matched_product_info(
                    item,
                    match_score=100.0,
                    low_stock_threshold=self.settings.LOW_STOCK_THRESHOLD,
                )
            if previous_product.id is not None and item.id is not None and item.id == previous_product.id:
                return build_matched_product_info(
                    item,
                    match_score=100.0,
                    low_stock_threshold=self.settings.LOW_STOCK_THRESHOLD,
                )
            if item.name.strip().lower() == previous_product.name.strip().lower():
                return build_matched_product_info(
                    item,
                    match_score=100.0,
                    low_stock_threshold=self.settings.LOW_STOCK_THRESHOLD,
                )
        return None

    def reset_session(self, session_id: str | None) -> dict[str, Any]:
        """Clear LangChain conversation history and product anchor for a session."""
        normalized_id = self.memory_store.normalize_session_id(session_id)
        cleared = self.memory_store.reset_session(normalized_id)
        return {
            "session_id": normalized_id,
            "cleared": cleared,
            "history_messages_count": 0,
        }

    def resolve_products(
        self,
        request_products: list[ProductItem] | None,
    ) -> tuple[list[ProductItem], DataSource]:
        """Resolve product catalog from request payload -> Express backend -> sample catalog."""
        if request_products is not None:
            return request_products, "request_payload"

        try:
            backend_products = self.backend_client.fetch_products()
            return backend_products, "backend_api"
        except BackendClientError as exc:
            logger.info("Backend catalog unavailable (%s); checking sample fallback.", exc)

        if self.settings.USE_SAMPLE_PRODUCTS_FALLBACK:
            sample_products = load_sample_products(self.settings.SAMPLE_PRODUCTS_PATH)
            return sample_products, "sample_catalog"

        return [], "none"

    def suggest_reply(
        self,
        request: SuggestReplyRequest,
        *,
        catalog_unavailable: bool = False,
        history: Sequence[BaseMessage] | None = None,
        fallback_context_product: MatchedProductInfo | None = None,
    ) -> tuple[SuggestReplyData, bool]:
        """Generate a grounded reply for an already-classified intent.

        Returns ``(reply_data, context_product_reused)``.
        """
        effective_auto_reply_stock = (
            request.auto_reply_stock_enabled
            if request.auto_reply_stock_enabled is not None
            else self.settings.AUTO_REPLY_STOCK_ENABLED
        )

        query_status: QueryStatus = "not_applicable"
        matched_product = None
        context_product_reused = False

        if request.intent == "cek_stok" and not effective_auto_reply_stock:
            query_status = "not_applicable"
            matched_product = None
        elif request.intent in ("cek_stok", "cek_harga"):
            if catalog_unavailable:
                query_status = "catalog_unavailable"
                matched_product = None
            else:
                if request.products is None:
                    products, resolved_source = self.resolve_products(None)
                    if resolved_source == "none":
                        query_status = "catalog_unavailable"
                        matched_product = None
                        reply = self.generative_service.generate_reply(
                            message=request.message,
                            intent=request.intent,
                            query_status=query_status,
                            matched_product=None,
                            use_generative=request.use_generative,
                            auto_reply_stock_enabled=effective_auto_reply_stock,
                            simulate_failure=request.simulate_failure,
                            history=history,
                            context_product_reused=False,
                        )
                        return reply, False
                else:
                    products = request.products

                match_result = match_product(
                    message=request.message,
                    products=products,
                    low_stock_threshold=self.settings.LOW_STOCK_THRESHOLD,
                )
                if match_result.query_status == "not_found" and match_result.active_product_count == 0:
                    query_status = "catalog_unavailable"
                    matched_product = None
                elif (
                    match_result.query_status == "missing_product_name"
                    and fallback_context_product is not None
                ):
                    reverified = self._resolve_context_product(fallback_context_product, products)
                    if reverified is not None:
                        query_status = "matched"
                        matched_product = reverified
                        context_product_reused = True
                    else:
                        query_status = match_result.query_status
                        matched_product = match_result.matched_product
                else:
                    query_status = match_result.query_status
                    matched_product = match_result.matched_product

        reply = self.generative_service.generate_reply(
            message=request.message,
            intent=request.intent,
            query_status=query_status,
            matched_product=matched_product,
            use_generative=request.use_generative,
            auto_reply_stock_enabled=effective_auto_reply_stock,
            simulate_failure=request.simulate_failure,
            history=history,
            context_product_reused=context_product_reused,
        )
        return reply, context_product_reused

    def respond(self, request: ChatbotRespondRequest) -> ChatbotRespondData:
        """Run full chatbot pipeline with LangChain context window memory."""
        effective_session_id = self.memory_store.normalize_session_id(
            request.session_id or request.sender_id
        )
        if request.reset_session:
            self.memory_store.reset_session(effective_session_id)

        history_messages = self.memory_store.get_window_messages(effective_session_id)
        last_product = self.memory_store.get_last_matched_product(effective_session_id)

        intent_prediction = self.intent_service.predict(request.message)
        detected_intent = intent_prediction["intent"]

        effective_auto_reply_stock = (
            request.auto_reply_stock_enabled
            if request.auto_reply_stock_enabled is not None
            else self.settings.AUTO_REPLY_STOCK_ENABLED
        )

        needs_catalog = detected_intent in ("cek_stok", "cek_harga") and not (
            detected_intent == "cek_stok" and not effective_auto_reply_stock
        )

        if needs_catalog:
            products, data_source = self.resolve_products(request.products)
        else:
            products = request.products if request.products is not None else []
            data_source = "request_payload" if request.products is not None else "none"

        reply_data, context_product_reused = self.suggest_reply(
            SuggestReplyRequest(
                message=request.message,
                intent=detected_intent,
                products=products,
                use_generative=request.use_generative,
                auto_reply_stock_enabled=effective_auto_reply_stock,
                simulate_failure=request.simulate_failure,
            ),
            catalog_unavailable=(needs_catalog and data_source == "none"),
            history=history_messages,
            fallback_context_product=last_product,
        )

        history_count = self.memory_store.record_turn(
            effective_session_id,
            user_message=request.message,
            assistant_reply=reply_data.reply,
            intent=detected_intent,
            matched_product=reply_data.matched_product,
        )

        return ChatbotRespondData(
            sender_id=request.sender_id,
            session_id=effective_session_id,
            channel=request.channel,
            original_message=intent_prediction["original_message"],
            normalized_message=intent_prediction["normalized_message"],
            intent=detected_intent,
            confidence=intent_prediction["confidence"],
            scores=intent_prediction["scores"],
            reply=reply_data.reply,
            source=reply_data.source,
            fallback_used=reply_data.fallback_used,
            fallback_reason=reply_data.fallback_reason,
            query_status=reply_data.query_status,
            matched_product=reply_data.matched_product,
            auto_reply_stock_enabled=reply_data.auto_reply_stock_enabled,
            disclaimer_included=reply_data.disclaimer_included,
            data_source=data_source,
            history_messages_count=history_count,
            context_product_reused=context_product_reused,
            requested_quantity=reply_data.requested_quantity,
            estimated_subtotal=reply_data.estimated_subtotal,
            formatted_subtotal=reply_data.formatted_subtotal,
        )
