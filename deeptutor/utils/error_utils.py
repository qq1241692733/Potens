#!/usr/bin/env python
"""
Error Utilities - Error formatting and handling utilities
"""

import ast
import json
import re
from typing import Any, Optional


def _find_json_block(message: str) -> Optional[str]:
    """Extract potential JSON block from message by matching braces."""
    start_idx = message.find("{")
    if start_idx == -1:
        return None

    brace_count = 0
    in_string = False
    escape_next = False

    for char_idx in range(start_idx, len(message)):
        char = message[char_idx]

        if escape_next:
            escape_next = False
            continue

        if char == "\\":
            escape_next = True
            continue

        if char == '"':
            in_string = not in_string
            continue

        if not in_string:
            if char == "{":
                brace_count += 1
            elif char == "}":
                brace_count -= 1
                if brace_count == 0:
                    return message[start_idx : char_idx + 1]

    return None


def _parse_dict_repr(message: str) -> Optional[dict[str, Any]]:
    """Parse a Python ``repr`` of an error dict.

    Providers and the SDKs wrapping them occasionally hand us
    ``str(body)`` instead of JSON — ``{'error': {'message': 'tpm_limited:
    ...'}}``. ``json.loads`` rejects that (single quotes), so the raw repr
    used to reach the UI verbatim.
    """
    match = re.search(r"\{.*\}", message, re.DOTALL)
    if not match:
        return None
    try:
        parsed = ast.literal_eval(match.group(0))
    except (ValueError, SyntaxError):
        return None
    return parsed if isinstance(parsed, dict) else None


def _extract_parts(error_data: Any) -> Optional[str]:
    """Pull ``message`` / ``type`` / ``code`` out of an error envelope."""
    if not isinstance(error_data, dict):
        return None
    error_info = error_data.get("error", error_data)
    if isinstance(error_info, str):
        return error_info
    if not isinstance(error_info, dict):
        return None
    parts = []
    if error_info.get("message"):
        parts.append(f"Message: {error_info['message']}")
    if error_info.get("type"):
        parts.append(f"Type: {error_info['type']}")
    if error_info.get("code"):
        parts.append(f"Code: {error_info['code']}")
    return " | ".join(parts) or None


def format_exception_message(exc: Exception) -> str:
    """
    Format exception message for better readability

    Args:
        exc: The exception to format

    Returns:
        Formatted error message
    """
    message = str(exc)

    # Try to parse JSON error messages (common in API errors)
    potential_json = _find_json_block(message)
    if potential_json:
        try:
            error_data = json.loads(potential_json)

            # Standard extraction logic
            extracted = _extract_parts(error_data)
            if extracted:
                return extracted
        except (json.JSONDecodeError, AttributeError):
            pass

    # Fall back to Python-dict reprs ("{'error': {'message': '...'}}").
    extracted = _extract_parts(_parse_dict_repr(message))
    if extracted:
        return extracted

    # Return original message if parsing fails
    return message
