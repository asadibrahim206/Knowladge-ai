from __future__ import annotations

import logging
import random
import time
from collections.abc import Callable
from typing import TypeVar

T = TypeVar("T")
logger = logging.getLogger(__name__)

# Gemini can temporarily return 429/5xx while capacity is constrained.
RETRYABLE_STATUS_CODES = {408, 429, 500, 502, 503, 504}


def call_with_gemini_retry(
    operation: Callable[[], T],
    *,
    operation_name: str,
    max_attempts: int = 4,
) -> T:
    """Retry transient Gemini/API failures with bounded exponential backoff."""
    for attempt in range(1, max_attempts + 1):
        try:
            return operation()
        except Exception as exc:
            status_code = (
                getattr(exc, "status_code", None)
                or getattr(exc, "code", None)
            )
            # Some SDK/network errors have no HTTP status; retry only known
            # transient network/server exceptions in that case.
            status_text = str(status_code) if status_code is not None else ""
            retryable = (
                status_text.isdigit()
                and int(status_text) in RETRYABLE_STATUS_CODES
            ) or exc.__class__.__name__ in {
                "ServerError",
                "TooManyRequests",
                "DeadlineExceeded",
                "ServiceUnavailable",
                "InternalServerError",
                "Timeout",
                "ConnectError",
                "ReadTimeout",
                "ConnectTimeout",
            }
            if not retryable or attempt >= max_attempts:
                raise

            delay = min(2 ** (attempt - 1), 8) + random.uniform(0, 0.35)
            logger.warning(
                "%s failed transiently (attempt %s/%s). Retrying in %.1fs: %s",
                operation_name,
                attempt,
                max_attempts,
                delay,
                exc,
            )
            time.sleep(delay)

    raise RuntimeError(f"{operation_name} failed after retries")
