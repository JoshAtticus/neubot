import threading
from typing import Dict, Any, Optional
from flask import has_request_context
from backend.utils import get_request_user_id, get_client_ip

conversation_sessions: Dict[str, Dict[str, Any]] = {}
conversation_sessions_lock = threading.Lock()

def get_conversation_session(session_id: Optional[str] = None) -> Dict[str, Any]:
    """
    Retrieves or initializes the session dictionary for a given session_id.
    If session_id is None, automatically infers user_id / client_ip from Flask request context.
    """
    if not session_id:
        if has_request_context():
            user_id = get_request_user_id()
            if not user_id:
                user_id = get_client_ip()
            session_id = user_id or "default"
        else:
            session_id = "default"
            
    with conversation_sessions_lock:
        if session_id not in conversation_sessions:
            conversation_sessions[session_id] = {}
        return conversation_sessions[session_id]

def clear_conversation_session(session_id: Optional[str] = None):
    """
    Resets the session dictionary for a given session_id.
    """
    if not session_id:
        if has_request_context():
            user_id = get_request_user_id()
            if not user_id:
                user_id = get_client_ip()
            session_id = user_id or "default"
        else:
            session_id = "default"
            
    with conversation_sessions_lock:
        if session_id in conversation_sessions:
            conversation_sessions[session_id] = {}
