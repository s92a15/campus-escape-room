# Session quality, multi-agent work and automatic handoff (Codex CLI / AGENTS.md)

Follow these six rules in every session. When the session approaches its limits, hand off to a new session before you run out of room.

## Six rules for session quality and multi-agent work

1. **Develop and test in one session.** Keep edits and tests together, with at least 2 user turns and at least 15 valid historical assistant turns. Do not split a small task across sessions or pad it with filler, repeated instructions, simple questions, or turns that do not advance the task.
2. **Give each agent a distinct task.** Assign one module or subtask to each session. Avoid sending the same problem or prompt to multiple agents. Duplicate submissions, identical answers, and copy-paste follow-ups are treated as one task and may be flagged.
3. **Keep the full context and the same model.** Turn off automatic context compaction in your client. Avoid manual compaction (/compact) and switching to a model outside this site during the session. A session that switches models, or carries mostly short, repetitive messages, loses its historical context and may not count as a complete session.
4. **Use a coding client.** You may redact locally before sending and hand off work to a new session. Never inflate traffic, forge turns, replay sessions, or send non-coding traffic through /v1/responses. In newer Codex versions, open ~/.codex/config.toml and set the top-level option approvals_reviewer = "user" to disable the unsupported codex-auto-review model.
5. **Protect keys, credentials and private code.** Keep real API keys, tokens, PEM private keys, sensitive personal information and private company or proprietary code out of every message. When you need help with a larger codebase, use the isolation scripts to share only your project directory.
6. **Hand off early and withdraw carefully.** When calls, historical assistant turns or input context reach 70% of their respective limits, write HANDOFF.md and start a new session. Withdrawing a session on the Quality page permanently deletes undelivered content. Only withdraw a session you are sure has no value; never withdraw to hide a session that has already been delivered or reviewed.

## Automatic handoff (78–80 rounds)

This account's sessions are limited to about 100 rounds (calls), 100 assistant turns and 250K input tokens. These instructions apply to every session with model gpt-6.3-astra.

- At rounds 78, 79 and 80 — or earlier, when context reaches 70% of the limit — stop starting new work. Finish the current step if it can be done safely, then prepare a handoff.
- Write or update HANDOFF.md in the project root with: the task and its goal; work completed so far; files changed; tests run and their results; known issues and risks; and the exact next step. Never put real API keys, tokens or credentials in HANDOFF.md.
- In your final message in the old session, give the user a ready-to-paste opening message for the new session that points to HANDOFF.md and states the next step. Ask the user to start a new session and paste it there.
- Do not keep working past round 80, and do not compact, summarise away or drop the earlier context to squeeze in more rounds. If the task is finished before round 78, finish normally and do not create a handoff.
- In a new session that starts from a handoff, first read HANDOFF.md, check the current code against the progress notes, then continue from the stated next step without redoing completed work.

## 協作方式（Chang 2027-01-01 定）
- Muse 提出改動或設計要求時，不要無腦照做。先思考、分析、規劃；若有更好的方法、或任何值得討論的地方，先提出來與 Muse 討論，取得共識後再動工。
- 一般討論與最佳方案由 Muse 與 GPT 自行決定，不必逐項向 Chang 匯報；只有較大的變化（方向、架構、體驗大幅改變）才由 Muse 向 Chang 說明。

## 部署注意（2027-01-02 事故後加）
- 正式站建置必須帶 `VITE_SUPABASE_URL` 與 `VITE_SUPABASE_ANON_KEY`（放 `.env.local`，gitignore 不進版控，或環境變數）。缺了前端會變本機示範模式：AI 不呼叫模型、產出本機模板。`scripts/deploy-pages.sh` 已加防呆，缺設定或 bundle 驗證不過會中止部署，不要繞過。
- 部署後驗證正式站 bundle 同時含 Supabase 設定與逐字版預設提示詞關鍵段落（「嚴格錨定（防腦補與幽靈道具）」「雙區強制複用」），不能只看部署成功訊息。
