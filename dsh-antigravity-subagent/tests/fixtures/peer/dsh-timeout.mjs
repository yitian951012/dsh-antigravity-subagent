/**
 * Test double for `@deepseek-ai/dsh-timeout`, which the ACP provider imports only for
 * `MAX_TIMER_DELAY_MS` (the upper bound its dispose-grace validator enforces).
 *
 * The value mirrors Node's maximum single `setTimeout` delay (2^31 - 1 ms), which is what
 * the real package exposes as the ceiling for every derived timer. Only the config
 * validation path reads it here, so the exact exported name/behavior is what matters.
 */

export const MAX_TIMER_DELAY_MS = 2_147_483_647
