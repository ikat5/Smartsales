"""Lane C: field force endpoints. Registered in app.main; add routes here, logic in app/field/."""
from fastapi import APIRouter

router = APIRouter(prefix="/field", tags=["field"])
