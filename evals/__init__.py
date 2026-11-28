"""DeepEval-based quality evaluation harness for Potens agents.

This package is intentionally self-contained and zero-intrusion: nothing
under ``deeptutor/``, ``tests/`` or ``pyproject.toml`` is modified. All
runtime data (settings, knowledge bases, workspaces) lives under an isolated
``DEEPTUTOR_HOME`` that is configured before any ``deeptutor`` import.
"""
