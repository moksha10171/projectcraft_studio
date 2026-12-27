"""Private projects on a public site.

Studio has no accounts. Run for yourself, every project is yours. Run as a public site
(PROJECTCRAFT_PUBLIC=1), each browser gets a random key in an HttpOnly cookie, and a project
can only be listed, opened, changed or deleted with the key that created it. Projects saved
before this was turned on belong to no browser: they stay in the database, out of sight.
"""
from __future__ import annotations

import os
import re
import secrets

from fastapi import HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import ProjectOwner

COOKIE = 'pc_owner'
KEY = re.compile(r'[A-Za-z0-9_-]{32,64}')
MAX_AGE = 400 * 24 * 3600  # The longest life browsers allow a cookie.
MAX_PROJECTS = 50


def public_site() -> bool:
    return os.environ.get('PROJECTCRAFT_PUBLIC', '').strip().lower() in {'1', 'true', 'yes', 'on'}


def _cookie(headers: dict[str, str]) -> str | None:
    for part in headers.get('cookie', '').split(';'):
        name, _, value = part.strip().partition('=')
        if name == COOKIE and KEY.fullmatch(value):
            return value
    return None


class OwnerCookie:
    """Gives each browser its key on a public site, and puts it on request.state.owner."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http' or not public_site():
            return await self.app(scope, receive, send)
        headers = {k.decode('latin-1'): v.decode('latin-1') for k, v in scope['headers']}
        owner = _cookie(headers)
        fresh = owner is None
        if fresh:
            owner = secrets.token_urlsafe(32)
        scope.setdefault('state', {})['owner'] = owner
        secure = scope.get('scheme') == 'https' or headers.get('x-forwarded-proto', '').split(',')[0].strip() == 'https'

        async def send_with_cookie(message):
            if fresh and message['type'] == 'http.response.start':
                value = f'{COOKIE}={owner}; Path=/; Max-Age={MAX_AGE}; HttpOnly; SameSite=Lax' + ('; Secure' if secure else '')
                message = {**message, 'headers': [*message.get('headers', []), (b'set-cookie', value.encode('latin-1'))]}
            await send(message)
        return await self.app(scope, receive, send_with_cookie)


def owner_of(request: Request) -> str | None:
    """The browser's key on a public site; None when Studio runs for one person."""
    return getattr(request.state, 'owner', None) if public_site() else None


def owns(db: Session, project_id: str, owner: str | None) -> bool:
    if owner is None:
        return True
    row = db.get(ProjectOwner, project_id)
    return bool(row and secrets.compare_digest(row.owner, owner))


def require(db: Session, project_id: str, owner: str | None) -> None:
    """The same answer as a project that does not exist, so another browser's projects cannot be found by trying ids."""
    if not owns(db, project_id, owner):
        raise HTTPException(404, 'Project not found')


def visible(db: Session, owner: str | None) -> set[str] | None:
    """Ids this browser may list, or None for all of them."""
    if owner is None:
        return None
    return set(db.scalars(select(ProjectOwner.project_id).where(ProjectOwner.owner == owner)).all())


def check_room(db: Session, owner: str | None) -> None:
    if owner is not None and len(visible(db, owner) or ()) >= MAX_PROJECTS:
        raise HTTPException(409, f'You have {MAX_PROJECTS} projects, the most this site keeps for one browser. Delete one to make room.')


def claim(db: Session, project_id: str, owner: str | None) -> None:
    if owner is not None:
        db.merge(ProjectOwner(project_id=project_id, owner=owner))
        db.commit()


def release(db: Session, project_id: str) -> None:
    row = db.get(ProjectOwner, project_id)
    if row:
        db.delete(row)
        db.commit()
