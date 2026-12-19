"""Lane A: factory and data endpoints. Registered in app.main; add routes here, logic in app/factory/."""
from fastapi import APIRouter

router = APIRouter(prefix="/factory", tags=["factory"])
