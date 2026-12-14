"""LangChain-backed conversation memory store with bounded context window and session TTL."""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field

from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, trim_messages

from src.schemas import IntentLabel, MatchedProductInfo

DEFAULT_SESSION_ID = "default-session"


@dataclass
class SessionContext:
    """Per-session LangChain message list plus verified product anchor for follow-ups."""

    messages: list[BaseMessage] = field(default_factory=list)
    last_active_at: float = field(default_factory=time.monotonic)
    last_matched_product: MatchedProductInfo | None = None
    last_intent: IntentLabel | None = None


class ConversationMemoryStore:
    """Thread-safe in-memory store managing LangChain chat histories with a sliding context window."""

    def __init__(
        self,
        *,
        max_messages: int = 10,
        session_ttl_seconds: float = 1800.0,
        max_sessions: int = 500,
    ) -> None:
        self.max_messages = max(2, int(max_messages))
        self.session_ttl_seconds = max(30.0, float(session_ttl_seconds))
        self.max_sessions = max(10, int(max_sessions))
        self._sessions: dict[str, SessionContext] = {}
        self._lock = threading.Lock()

    @staticmethod
    def normalize_session_id(session_id: str | None) -> str:
        """Normalize incoming session or sender identifier into a safe bounded key."""
        if not session_id or not isinstance(session_id, str):
            return DEFAULT_SESSION_ID
        cleaned = session_id.strip()
        if not cleaned:
            return DEFAULT_SESSION_ID
        return cleaned[:128]

    def _prune_locked(self, now: float) -> None:
        expired_keys = [
            key
            for key, ctx in self._sessions.items()
            if (now - ctx.last_active_at) > self.session_ttl_seconds
        ]
        for key in expired_keys:
            self._sessions.pop(key, None)

        if len(self._sessions) > self.max_sessions:
            sorted_keys = sorted(
                self._sessions.keys(),
                key=lambda k: self._sessions[k].last_active_at,
            )
            overflow = len(self._sessions) - self.max_sessions
            for key in sorted_keys[:overflow]:
                self._sessions.pop(key, None)

    def _trim_messages_locked(self, messages: list[BaseMessage]) -> list[BaseMessage]:
        if not messages:
            return []
        trimmed = trim_messages(
            messages,
            strategy="last",
            max_tokens=self.max_messages,
            token_counter=len,
            allow_partial=False,
        )
        return list(trimmed)

    def _get_or_create_locked(self, session_id: str, now: float) -> SessionContext:
        self._prune_locked(now)
        ctx = self._sessions.get(session_id)
        if ctx is None:
            ctx = SessionContext(last_active_at=now)
            self._sessions[session_id] = ctx
            self._prune_locked(now)
        else:
            ctx.last_active_at = now
        return ctx

    def get_window_messages(self, session_id: str | None) -> list[BaseMessage]:
        """Return a snapshot list of recent LangChain messages inside the context window."""
        key = self.normalize_session_id(session_id)
        now = time.monotonic()
        with self._lock:
            self._prune_locked(now)
            ctx = self._sessions.get(key)
            if ctx is None:
                return []
            ctx.last_active_at = now
            ctx.messages = self._trim_messages_locked(ctx.messages)
            return list(ctx.messages)

    def get_last_matched_product(self, session_id: str | None) -> MatchedProductInfo | None:
        """Return the last verified product discussed in this session for follow-up queries."""
        key = self.normalize_session_id(session_id)
        now = time.monotonic()
        with self._lock:
            self._prune_locked(now)
            ctx = self._sessions.get(key)
            if ctx is None:
                return None
            ctx.last_active_at = now
            return ctx.last_matched_product

    def record_turn(
        self,
        session_id: str | None,
        *,
        user_message: str,
        assistant_reply: str,
        intent: IntentLabel,
        matched_product: MatchedProductInfo | None = None,
    ) -> int:
        """Append a completed turn to LangChain message window and trim to max_messages."""
        key = self.normalize_session_id(session_id)
        now = time.monotonic()
        with self._lock:
            ctx = self._get_or_create_locked(key, now)
            ctx.messages.append(HumanMessage(content=user_message.strip()))
            ctx.messages.append(AIMessage(content=assistant_reply.strip()))
            ctx.messages = self._trim_messages_locked(ctx.messages)
            ctx.last_intent = intent
            if matched_product is not None:
                ctx.last_matched_product = matched_product
            ctx.last_active_at = now
            return len(ctx.messages)

    def get_session_message_count(self, session_id: str | None) -> int:
        """Return current number of retained messages in the session's context window."""
        key = self.normalize_session_id(session_id)
        now = time.monotonic()
        with self._lock:
            self._prune_locked(now)
            ctx = self._sessions.get(key)
            if ctx is None:
                return 0
            return len(ctx.messages)

    def reset_session(self, session_id: str | None) -> bool:
        """Clear a single session's LangChain chat history and product context."""
        key = self.normalize_session_id(session_id)
        with self._lock:
            existed = key in self._sessions
            self._sessions.pop(key, None)
            return existed

    def clear_all(self) -> None:
        """Clear all stored sessions (useful for test isolation)."""
        with self._lock:
            self._sessions.clear()

    @property
    def active_session_count(self) -> int:
        """Return number of currently active (non-expired) sessions."""
        now = time.monotonic()
        with self._lock:
            self._prune_locked(now)
            return len(self._sessions)
