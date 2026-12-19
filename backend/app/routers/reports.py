"""Reports shared by all lanes (docs/plan/MASTER_PLAN.md section 4 rules). Registered in app.main."""
from fastapi import APIRouter

router = APIRouter(prefix="/reports", tags=["reports"])
