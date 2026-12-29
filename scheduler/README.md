# MTL collector schedule

The repository's existing GitHub cron (05:30 UTC, 08:30 Baghdad) can be delayed by GitHub. This isolated Cloudflare Worker independently invokes the **existing** three collectors at 05:30 UTC. At 05:40 and 05:50 UTC it checks for a missing or failed automatic invocation and retries only when appropriate. The native GitHub cron remains an independent fallback. Existing workflow-level serialization plus the early same-day automatic-run gate avoid replaying a successful automatic collection, including when the ingest step succeeded but a subsequent artifact upload failed; explicitly unmarked manual runs are unchanged. This is not a transactional exactly-once guarantee if the ingest itself fails after a partial write. A queued workflow is not evidence of timely execution. Cloudflare invocation and GitHub runner allocation are not hard real-time guarantees; monitor actual start time and logs.

## Activation

1. Create a fine-grained GitHub PAT, scoped only to this repository, with Actions read/write permission (Metadata read is implicit). Choose a reasonable expiry, and renew before it expires. Store it as the repository Actions secret `MTL_SCHEDULER_GITHUB_TOKEN`. Do not post it in chat, commit it, or enter it in a URL.
2. Run **Deploy MTL collector scheduler** on main. It uses the existing Cloudflare deployment credentials, checks token read access, installs its secret directly into the isolated Worker and deploys the Cron. No site Worker, D1 or email configuration is modified. If the token is absent the workflow explicitly skips deployment and existing GitHub schedules remain in place.
3. Verify Cloudflare's actual 05:30 UTC cron invocation and all three GitHub Actions workflow dispatch run timestamps; verify that any duplicate scheduled event reports "Automatic collector skipped" and never calls its ingest script. Verify D1 completion via usual source logs, not test dispatch from the verification workflow.
4. In the event of a token expiry or network failure, the original GitHub cron remains active. Renew the token and manually re-run deployment; extended GitHub execution delays may still occur.

Independent scheduler has no public HTTP route. Tests use mocked APIs only. Running tests does not access MEED, Telegram or D1.
