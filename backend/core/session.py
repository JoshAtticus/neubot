import threading
import json
from datetime import datetime
from typing import Dict, Any, Optional, List
from flask import has_request_context
from backend.utils import get_request_user_id, get_client_ip
from backend.database import get_db_connection

conversation_sessions: Dict[str, Dict[str, Any]] = {}
conversation_sessions_lock = threading.Lock()

def get_conversation_session(session_id: Optional[str] = None) -> Dict[str, Any]:
    """
    Retrieves or initializes the session dictionary for a given session_id.
    If session_id is None, automatically infers user_id / client_ip from Flask request context.
    Persists and loads client_skills across multi-worker Gunicorn processes via DB.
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
        
        session = conversation_sessions[session_id]
        if "client_skills" not in session:
            try:
                with get_db_connection() as conn:
                    cur = conn.cursor()
                    cur.execute('SELECT skills_json FROM session_client_skills WHERE session_id = ?', (session_id,))
                    row = cur.fetchone()
                    if row and row['skills_json']:
                        session["client_skills"] = json.loads(row['skills_json'])
            except Exception:
                pass
                
        return session

def save_session_client_skills(session_id: Optional[str], skills: List[Dict[str, Any]]) -> str:
    """
    Saves client skills to in-memory session and persists to SQLite database.
    Returns the resolved session_id.
    """
    session = get_conversation_session(session_id)
    if not session_id:
        if has_request_context():
            user_id = get_request_user_id()
            if not user_id:
                user_id = get_client_ip()
            session_id = user_id or "default"
        else:
            session_id = "default"
            
    with conversation_sessions_lock:
        session["client_skills"] = skills
        
    try:
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        skills_json = json.dumps(skills)
        with get_db_connection() as conn:
            cur = conn.cursor()
            cur.execute('''
            INSERT INTO session_client_skills (session_id, skills_json, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(session_id) DO UPDATE SET skills_json=excluded.skills_json, updated_at=excluded.updated_at
            ''', (session_id, skills_json, now_str))
            conn.commit()
    except Exception:
        pass

    return session_id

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
        try:
            with get_db_connection() as conn:
                cur = conn.cursor()
                cur.execute('DELETE FROM session_client_skills WHERE session_id = ?', (session_id,))
                conn.commit()
        except Exception:
            pass
