"""Optional separate contest process; no grader or lesion weights load here.

The built-in integration in main.py reuses loaded specialists. This standalone
entry point supports explicit CPU fixtures or template-only explanations.
"""
from fastapi import FastAPI
from contest_bridge import create_router
app=FastAPI(title='RetinaX private contest service')
app.include_router(create_router())
