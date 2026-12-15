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

    def test_multi_turn_subtotal_estimation_and_pack_size_guard(
        self,
        client: TestClient,
        sample_products_raw: list[dict[str, Any]],
    ) -> None:
        # 1. Packaging size in product name ("beras 5kg") must NOT multiply by 5
        pack_res = client.post(
            "/ai/chatbot/respond",
            json={
                "message": "harga beras 5kg brp?",
                "session_id": "subtotal-pack-check",
                "products": sample_products_raw,
                "use_generative": False,
            },
        )
        assert pack_res.status_code == 200
        dp = pack_res.json()["data"]
        assert dp["matched_product"]["name"] == "Beras Medium 5 kg"
        assert dp["requested_quantity"] is None
        assert dp["estimated_subtotal"] is None

        # 2. Multi-turn follow-up: "harga gulaa berapa?" -> "kalau beli 5 kg berapa?"
        t1 = client.post(
            "/ai/chatbot/respond",
            json={
                "message": "harga gulaa berapa?",
                "session_id": "subtotal-session-01",
                "products": sample_products_raw,
                "use_generative": False,
            },
        )
        assert t1.status_code == 200
        assert t1.json()["data"]["estimated_subtotal"] is None

        t2 = client.post(
            "/ai/chatbot/respond",
            json={
                "message": "kalau beli 5 kg berapa?",
                "session_id": "subtotal-session-01",
                "products": sample_products_raw,
                "use_generative": False,
            },
        )
        assert t2.status_code == 200
        d2 = t2.json()["data"]
        assert d2["intent"] == "cek_harga"
        assert d2["context_product_reused"] is True
        assert d2["matched_product"]["name"] == "Gula Pasir 1 kg"
        assert d2["requested_quantity"] == 5.0
        assert d2["estimated_subtotal"] == 87500.0
        assert d2["formatted_subtotal"] == "Rp87.500"
        assert "Rp87.500" in d2["reply"]
        assert "Rp17.500" in d2["reply"]

        # 3. Direct single-turn quantity: "harga 3 rak telur berapa?"
        t3 = client.post(
            "/ai/chatbot/respond",
            json={
                "message": "harga 3 rak telur berapa?",
                "session_id": "subtotal-session-02",
                "products": sample_products_raw,
                "use_generative": False,
            },
        )
        assert t3.status_code == 200
        d3 = t3.json()["data"]
        assert d3["matched_product"]["name"] == "Telur Ayam Ras 1 Rak"
        assert d3["requested_quantity"] == 3.0
        assert d3["estimated_subtotal"] == 174000.0
        assert d3["formatted_subtotal"] == "Rp174.000"
        assert "Rp174.000" in d3["reply"]

    def test_lcel_pipeline_trims_history_and_guards_wrong_subtotal_math(
        self,
        client: TestClient,
        sample_products_raw: list[dict[str, Any]],
        monkeypatch: pytest.MonkeyPatch,
    ) -> None:
        test_settings = Settings(
            GEMINI_API_KEY="fake-lcel-key",
            GEMINI_MAX_CALLS_PER_MINUTE=30,
            GEMINI_TIMEOUT_SECONDS=5.0,
            CHAT_HISTORY_MAX_MESSAGES=2,
        )
        monkeypatch.setattr(main_module.generative_service, "settings", test_settings)
        monkeypatch.setattr(
            main_module.generative_service,
            "rate_limiter",
            SlidingWindowRateLimiter(max_calls=30, window_seconds=60.0),
        )

        # Fake LLM returns WRONG math (Rp90.000 instead of Rp87.500) -> guard must reject & fallback!
        captured_lengths: list[int] = []

        def _bad_math_llm(prompt_value: Any) -> AIMessage:
            captured_lengths.append(len(prompt_value.to_messages()))
            return AIMessage(
                content=(
                    "Perkiraan total 5 kg Gula Pasir 1 kg adalah Rp90.000 "
                    "(stok tersedia, perkiraan)."
                )
            )

        monkeypatch.setattr(
            main_module.generative_service,
            "_get_langchain_llm",
            lambda: RunnableLambda(_bad_math_llm),
        )

        # Seed session with 2 prior turns (4 messages), while LCEL trimmer caps at 2
        client.post(
            "/ai/chatbot/respond",
            json={
                "message": "halo",
                "session_id": "lcel-guard-01",
                "products": sample_products_raw,
                "use_generative": False,
            },
        )
        client.post(
            "/ai/chatbot/respond",
            json={
                "message": "harga gula berapa?",
                "session_id": "lcel-guard-01",
                "products": sample_products_raw,
                "use_generative": False,
            },
        )

        res = client.post(
            "/ai/chatbot/respond",
            json={
                "message": "kalau beli 5 kg berapa?",
                "session_id": "lcel-guard-01",
                "products": sample_products_raw,
                "use_generative": True,
            },
        )
        assert res.status_code == 200
        data = res.json()["data"]
        # LCEL trimmer trimmed 4 history messages -> 2 + System + current Human = 4 total
        assert captured_lengths == [4]
        assert data["source"] == "fallback_rule"
        assert data["fallback_used"] is True
        assert data["fallback_reason"] == "factuality_guard_failed:missing_exact_estimated_subtotal"
        assert "Rp87.500" in data["reply"]
