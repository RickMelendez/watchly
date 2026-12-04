"""How often each monitor is checked. Frequencies are stored in seconds.

Check rounds run every 30 seconds (see cron.py), so 30 s is the shortest interval Watchly can keep.
"""
MIN_FREQUENCY_SECONDS = 30
MAX_FREQUENCY_SECONDS = 86400
DEFAULT_FREQUENCY_SECONDS = 60
# Rounds start a second or two apart from the ideal 30 s; without slack a 60 s monitor checked at
# 59 s would wait for the next round and really run every 90 s.
ROUND_SLACK_SECONDS = 5
FREQUENCY_ERROR = "Frequency must be a whole number of seconds between %d and %d" % (
    MIN_FREQUENCY_SECONDS, MAX_FREQUENCY_SECONDS)


def is_valid_frequency(value):
    # bool is an int in Python; true must not pass as one second.
    return (isinstance(value, int) and not isinstance(value, bool)
            and MIN_FREQUENCY_SECONDS <= value <= MAX_FREQUENCY_SECONDS)


def select_due(websites, last_checked, now):
    """Returns the websites whose interval has passed since their last check.

    last_checked maps website id to the time of its latest metric; missing means never checked.
    Rows saved before frequencies were enforced can hold values under 30, so those wait 30 s.
    """
    due = []
    for website in websites:
        last = last_checked.get(website.id)
        interval = max(website.frequency or DEFAULT_FREQUENCY_SECONDS, MIN_FREQUENCY_SECONDS)
        if last is None or (now - last).total_seconds() >= interval - ROUND_SLACK_SECONDS:
            due.append(website)
    return due
