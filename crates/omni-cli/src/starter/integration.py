"""Edit this file to connect your provider. Python 3.9+, no build required."""

MODEL = "default"
REQUIRES_API_KEY = False  # Set True for per-account keys via omni auth login.


def respond(prompt, history, api_key):
    """Return one string. History is a list of prior {role, content} messages.

    Replace the next line with your integration. Use a timeout on network calls.
    Never hard-code a key here or include it in logs, errors or responses.
    """
    return f"Hello from __ID__! You said: {prompt}"
