"""Alert email through the Resend HTTP API (free plan: 3,000 emails a month, 100 a day)."""
import asyncio
import os

import httpx
from dotenv import load_dotenv

from app.utils.logger import logger

load_dotenv()

RESEND_API_URL = "https://api.resend.com/emails"
RESEND_TIMEOUT_SECONDS = 10
RESEND_API_KEY = os.getenv("RESEND_API_KEY")
# Until you verify a domain in Resend, only onboarding@resend.dev works, and only to your own Resend email.
ALERT_FROM_EMAIL = os.getenv("ALERT_FROM_EMAIL", "Watchly <onboarding@resend.dev>")

if not RESEND_API_KEY:
    logger.warning("RESEND_API_KEY is not set; alert emails are disabled.")


async def send_email(to_email, subject, message):
    """Returns True when Resend accepted the email. Never raises: a failed email must not stop the checks."""
    if not RESEND_API_KEY:
        return False
    payload = {"from": ALERT_FROM_EMAIL, "to": [to_email], "subject": subject, "text": message}
    try:
        async with httpx.AsyncClient(timeout=RESEND_TIMEOUT_SECONDS) as client:
            response = await client.post(RESEND_API_URL, json=payload,
                                         headers={"Authorization": f"Bearer {RESEND_API_KEY}"})
    except httpx.HTTPError as exc:
        logger.error("Alert email failed: %s", type(exc).__name__)
        return False
    if response.status_code >= 300:
        logger.error("Resend refused the alert email: HTTP %s", response.status_code)
        return False
    return True


if __name__ == "__main__":
    recipient = os.getenv("TEST_EMAIL_TO")
    if not recipient:
        raise SystemExit("Set TEST_EMAIL_TO to the address that should receive the test email.")
    print(asyncio.run(send_email(recipient, "Test email from Watchly", "Resend is wired up.")))
