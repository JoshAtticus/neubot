import werkzeug.urls
import werkzeug.wrappers.response
from urllib.parse import urlsplit, urlunsplit, quote

_orig_iri_to_uri = werkzeug.urls.iri_to_uri

def safe_iri_to_uri(iri: str) -> str:
    """
    Safely converts an IRI to a URI.
    If Werkzeug's default iri_to_uri fails (e.g. when a custom URI scheme like
    ms-app:// has a hostname/netloc label exceeding the IDNA 63-character limit),
    this fallback formats the URI without calling IDNA encoding on the hostname.
    """
    try:
        return _orig_iri_to_uri(iri)
    except (UnicodeError, UnicodeEncodeError):
        p = urlsplit(iri)
        netloc = p.hostname or ''
        if ':' in netloc:
            netloc = f'[{netloc}]'
        if p.port:
            netloc = f'{netloc}:{p.port}'
        if p.username:
            auth = quote(p.username, safe="%!$&'()*+,;=")
            if p.password:
                auth = f"{auth}:{quote(p.password, safe='%!$&()*+,;=')}"
            netloc = f"{auth}@{netloc}"
        
        path = quote(p.path, safe="%!$&'()*+,/:;=@")
        query = quote(p.query, safe="%!$&'()*+,/:;=?@")
        fragment = quote(p.fragment, safe="%!#$&'()*+,/:;=?@")
        return urlunsplit((p.scheme, netloc, path, query, fragment))

def apply_patch():
    werkzeug.urls.iri_to_uri = safe_iri_to_uri
    werkzeug.wrappers.response.iri_to_uri = safe_iri_to_uri

apply_patch()
