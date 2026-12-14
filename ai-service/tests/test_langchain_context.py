"""Tests for LangChain LCEL integration, multi-turn context window, and session management."""

from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage, HumanMessage
from langchain_core.runnables import RunnableLambda

from src import main as main_module
from src.config import Settings
from src.conversation_memory import ConversationMemoryStore
from src.generative_service import SlidingWindowRateLimiter


class TestLangChainContextWindow:
    """Verify LangChain prompt/history wiring, sliding context window, and follow-ups."""

    def test_health_reports_langchain_and_context_window_config(
        self,
        client: TestClient,
    ) -> None:
        response = client.get("/ai/health")
        assert response.status_code == 200
        data = response.json()["data"]
        assert data["langchain_enabled"] is True
        assert data["context_window_max_messages"] == main_module.settings.CHAT_HISTORY_MAX_MESSAGES

    def test_multi_turn_follow_up_reuses_live_verified_product_from_context(
        self,
        client: TestClient,
        sample_products_raw: list[dict[str, Any]],
    ) -> None:
        # Turn 1: Customer asks price of sugar (with typo)
        turn1 = client.post(
            "/ai/chatbot/respond",
            json={
                "message": "harga gulaa berapa?",
                "session_id": "pelanggan-context-01",
                "products": sample_products_raw,
                "use_generative": False,
            },
        )
        assert turn1.status_code == 200
        d1 = turn1.json()["data"]
        assert d1["session_id"] == "pelanggan-context-01"
        assert d1["intent"] == "cek_harga"
        assert d1["query_status"] == "matched"
        assert d1["matched_product"]["name"] == "Gula Pasir 1 kg"
        assert d1["context_product_reused"] is False
        assert d1["history_messages_count"] == 2

        # Turn 2: Follow-up without repeating product name ("kalau stoknya masih ada?")
        turn2 = client.post(
            "/ai/chatbot/respond",
            json={
                "message": "kalau stoknya masih ada?",
                "session_id": "pelanggan-context-01",
                "products": sample_products_raw,
                "use_generative": False,
            },
        )
        assert turn2.status_code == 200
        d2 = turn2.json()["data"]
        assert d2["intent"] == "cek_stok"
        assert d2["query_status"] == "matched"
        assert d2["matched_product"]["name"] == "Gula Pasir 1 kg"
        assert d2["context_product_reused"] is True
        assert d2["history_messages_count"] == 4
        assert "tersedia" in d2["reply"].lower()
        assert "perkiraan" in d2["reply"].lower()

        # Turn 3: Catalog stock changes to menipis (2 kg) -> must use FRESH live stock, never stale
        updated_catalog = [dict(item) for item in sample_products_raw]
        for item in updated_catalog:
            if item.get("sku") == "GUL-1KG":
                item["stock"] = "2.000"

        turn3 = client.post(
            "/ai/chatbot/respond",
            json={
                "message": "stoknya masih ada?",
                "session_id": "pelanggan-context-01",
                "products": updated_catalog,
                "use_generative": False,
            },
        )
        assert turn3.status_code == 200
        d3 = turn3.json()["data"]
        assert d3["matched_product"]["stock_status"] == "menipis"
        assert d3["context_product_reused"] is True
        assert "menipis" in d3["reply"].lower()

    def test_langchain_lcel_chain_passes_history_and_trims_context_window(
        self,
        client: TestClient,
        sample_products_raw: list[dict[str, Any]],
        monkeypatch: pytest.MonkeyPatch,
    ) -> None:
        small_memory = ConversationMemoryStore(max_messages=4, session_ttl_seconds=600.0)
        monkeypatch.setattr(main_module.orchestrator, "memory_store", small_memory)
        monkeypatch.setattr(main_module, "memory_store", small_memory)

        test_settings = Settings(
            GEMINI_API_KEY="fake-langchain-test-key",
            GEMINI_MAX_CALLS_PER_MINUTE=30,
            GEMINI_TIMEOUT_SECONDS=5.0,
        )
        monkeypatch.setattr(main_module.generative_service, "settings", test_settings)
        monkeypatch.setattr(
            main_module.generative_service,
            "rate_limiter",
            SlidingWindowRateLimiter(max_calls=30, window_seconds=60.0),
        )

        captured_prompt_messages: list[list[Any]] = []

        def _fake_llm(prompt_value: Any) -> AIMessage:
            msgs = prompt_value.to_messages()
            captured_prompt_messages.append(msgs)
            last_human = msgs[-1].content.lower()
            if "gula" in last_human or "stoknya" in last_human:
                return AIMessage(
                    content=(
                        "Gula Pasir 1 kg harganya Rp17.500/kg dengan status stok tersedia "
                        "(perkiraan 40 kg, mohon konfirmasi pemilik)."
                    )
                )
            return AIMessage(content="Halo! Selamat datang di Toko Indo Telur, ada yang bisa dibantu?")

        monkeypatch.setattr(
            main_module.generative_service,
            "_get_langchain_llm",
            lambda: RunnableLambda(_fake_llm),
        )

        # Turn 1
        r1 = client.post(
            "/ai/chatbot/respond",
            json={
                "message": "halo",
                "session_id": "lc-window-01",
                "products": sample_products_raw,
                "use_generative": True,
            },
        )
        assert r1.status_code == 200
        assert r1.json()["data"]["source"] == "gemini"
        # Turn 1 prompt = [SystemMessage, HumanMessage] (0 history)
        assert len(captured_prompt_messages[0]) == 2

        # Turn 2
        r2 = client.post(
            "/ai/chatbot/respond",
            json={
                "message": "harga gula berapa?",
                "session_id": "lc-window-01",
                "products": sample_products_raw,
                "use_generative": True,
            },
        )
        assert r2.status_code == 200
        assert r2.json()["data"]["source"] == "gemini"
        # Turn 2 prompt = [System, Human(t1), AI(t1), Human(t2)]
        assert len(captured_prompt_messages[1]) == 4
        assert isinstance(captured_prompt_messages[1][1], HumanMessage)
        assert isinstance(captured_prompt_messages[1][2], AIMessage)

        # Turn 3
        r3 = client.post(
            "/ai/chatbot/respond",
            json={
                "message": "stoknya masih ada?",
                "session_id": "lc-window-01",
                "products": sample_products_raw,
                "use_generative": True,
            },
        )
        assert r3.status_code == 200
        d3 = r3.json()["data"]
        assert d3["source"] == "gemini"
        assert d3["context_product_reused"] is True
        # Turn 3 received 4 history messages (max_messages=4) + System + current Human = 6
        assert len(captured_prompt_messages[2]) == 6
        # Stored history after Turn 3 must remain trimmed to max_messages=4
        assert d3["history_messages_count"] == 4

        # Turn 4: history must STILL be capped at 4 (not 6!)
        r4 = client.post(
            "/ai/chatbot/respond",
            json={
                "message": "halo lagi",
                "session_id": "lc-window-01",
                "products": sample_products_raw,
                "use_generative": True,
            },
        )
        assert r4.status_code == 200
        assert len(captured_prompt_messages[3]) == 6
        assert r4.json()["data"]["history_messages_count"] == 4

    def test_sessions_are_strictly_isolated(
        self,
        client: TestClient,
        sample_products_raw: list[dict[str, Any]],
    ) -> None:
        r_a = client.post(
            "/ai/chatbot/respond",
            json={
                "message": "harga gula berapa?",
                "session_id": "user-A",
                "products": sample_products_raw,
                "use_generative": False,
            },
        )
        assert r_a.status_code == 200
        assert r_a.json()["data"]["matched_product"]["name"] == "Gula Pasir 1 kg"

        r_b = client.post(
            "/ai/chatbot/respond",
            json={
                "message": "stoknya masih ada?",
                "session_id": "user-B",
                "products": sample_products_raw,
                "use_generative": False,
            },
        )
        assert r_b.status_code == 200
        d_b = r_b.json()["data"]
        assert d_b["query_status"] == "missing_product_name"
        assert d_b["matched_product"] is None
        assert d_b["context_product_reused"] is False

    def test_reset_session_endpoint_and_inline_flag_clear_history(
        self,
        client: TestClient,
        sample_products_raw: list[dict[str, Any]],
    ) -> None:
        client.post(
            "/ai/chatbot/respond",
            json={
                "message": "harga gula berapa?",
                "session_id": "user-reset",
                "products": sample_products_raw,
                "use_generative": False,
            },
        )

        # Reset via DELETE endpoint
        del_res = client.delete("/ai/sessions/user-reset")
        assert del_res.status_code == 200
        assert del_res.json()["success"] is True
        assert del_res.json()["data"]["cleared"] is True
        assert del_res.json()["data"]["history_messages_count"] == 0

        after_del = client.post(
            "/ai/chatbot/respond",
            json={
                "message": "stoknya masih ada?",
                "session_id": "user-reset",
                "products": sample_products_raw,
                "use_generative": False,
            },
        )
        assert after_del.status_code == 200
        assert after_del.json()["data"]["query_status"] == "missing_product_name"
        assert after_del.json()["data"]["history_messages_count"] == 2

        # Inline reset_session=True resets before processing
        inline_reset = client.post(
            "/ai/chatbot/respond",
            json={
                "message": "halo",
                "session_id": "user-reset",
                "products": sample_products_raw,
                "use_generative": False,
                "reset_session": True,
            },
        )
        assert inline_reset.status_code == 200
        assert inline_reset.json()["data"]["history_messages_count"] == 2
