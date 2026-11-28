from fastapi import FastAPI
from contest_bridge import create_router
from vendor.explain_service.backends import FakeBackend
app=FastAPI()
app.include_router(create_router(vlm_backend=FakeBackend(dict(claims=[dict(lesion_type='NV',present=True,point=[500,300],confidence=.7)]))))
