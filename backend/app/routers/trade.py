"""Lane B: trade endpoints. Registered in app.main; add routes here, logic in app/trade/."""
from fastapi import APIRouter

router = APIRouter(prefix="/trade", tags=["trade"])
