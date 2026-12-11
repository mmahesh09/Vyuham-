"""Generative AI: LLM providers (LiteLLM), prompts with versions, knowledge bases, RAG, agents, conversations.

Every model call goes through one gateway function, and app/guardrails runs inside it, so nothing can call a
model around the guardrails. Provider keys live in app/secrets_store.py. Heavy work runs on the `ai` queue.
Roadmap Phase 4."""
