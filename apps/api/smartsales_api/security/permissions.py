"""Role to permission map. It matches the frontend's (src/mocks/fixtures/users.ts)."""

ALL = frozenset(
    {
        "data.upload",
        "data.view",
        "territory.view",
        "territory.edit",
        "beat.optimize",
        "target.view",
        "target.override",
        "forecast.view",
        "production.edit",
        "plan.approve",
        "plan.publish",
        "plan.restore",
        "audit.view",
        "export.create",
        "settings.manage",
        "job.cancel",
    }
)

ROLE_PERMISSIONS: dict[str, frozenset[str]] = {
    "owner": ALL,
    "manager": ALL - {"settings.manage"},
    "planner": frozenset(
        {
            "data.upload",
            "data.view",
            "territory.view",
            "territory.edit",
            "beat.optimize",
            "target.view",
            "target.override",
            "forecast.view",
            "production.edit",
            "export.create",
            "job.cancel",
        }
    ),
    "salesman": frozenset({"territory.view", "target.view"}),
    "admin": frozenset(
        {
            "data.upload",
            "data.view",
            "territory.view",
            "audit.view",
            "settings.manage",
            "job.cancel",
        }
    ),
    "auditor": frozenset(
        {"data.view", "territory.view", "target.view", "forecast.view", "audit.view"}
    ),
}


def permissions_for(roles: list[str]) -> frozenset[str]:
    return frozenset().union(*(ROLE_PERMISSIONS.get(r, frozenset()) for r in roles))
