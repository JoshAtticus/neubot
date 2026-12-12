(function () {
    'use strict';

    const LAUNCHER_API = 'https://id.joshattic.us/account/launcher-apps';
    const MANAGE_URL = 'https://id.joshattic.us/dashboard';
    const CUBE_LOGO_URL = 'https://joshattic.us/_astro/cube.DDWGWCGk.svg';
    const PREFS_KEY = 'joshatticus_launcher_prefs_v1';
    const MOBILE_QUERY = '(max-width: 640px)';

    function normalizeUrl(url) {
        if (!url || typeof url !== 'string') return '';
        return url.replace(/^http:\/\/id\.joshattic\.us/i, 'https://id.joshattic.us');
    }

    function escapeHtml(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function isMobile() {
        return window.matchMedia(MOBILE_QUERY).matches;
    }

    function loadPrefs() {
        try {
            const raw = localStorage.getItem(PREFS_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                return {
                    sort: parsed.sort || 'recent',
                    pinned: Array.isArray(parsed.pinned) ? parsed.pinned.map(String) : [],
                    order: Array.isArray(parsed.order) ? parsed.order.map(String) : []
                };
            }
        } catch (e) {
            // ignore storage errors
        }
        return { sort: 'recent', pinned: [], order: [] };
    }

    function savePrefs(prefs) {
        try {
            localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
        } catch (e) {
            // ignore storage errors
        }
    }

    class JoshAtticusUI {
        constructor() {
            this.state = {
                authenticated: false,
                user: null,
                accessToken: null
            };
            this.activePopup = null; // 'account' | 'apps' | null
            this.appsData = null; // { linked: [], featured: [] }
            this.appsLoading = false;
            this.appsError = null; // 'auth' | 'network' | null
            this.editMode = false;
            this.prefs = loadPrefs();
            this.draggedAppId = null;

            this.appsBtn = document.getElementById('ja-apps-btn');
            this.accountBtn = document.getElementById('ja-account-btn');
            this.headerAvatarImg = document.getElementById('ja-header-avatar');

            if (!this.appsBtn || !this.accountBtn) return;

            this._createOverlayElements();
            this._bindEvents();
        }

        _createOverlayElements() {
            // Scrim for mobile bottom sheets
            this.scrim = document.createElement('div');
            this.scrim.className = 'ja-scrim';
            this.scrim.setAttribute('aria-hidden', 'true');
            document.body.appendChild(this.scrim);

            // Account popup
            this.accountPopup = document.createElement('div');
            this.accountPopup.className = 'ja-popup ja-account-popup';
            this.accountPopup.setAttribute('role', 'dialog');
            this.accountPopup.setAttribute('aria-label', 'Account menu');
            this.accountPopup.innerHTML = `
                <div class="ja-drag-handle-wrap" data-ja-drag-handle><div class="ja-drag-handle"></div></div>
                <div class="ja-account-content"></div>
            `;
            document.body.appendChild(this.accountPopup);

            // Apps launcher popup
            this.appsPopup = document.createElement('div');
            this.appsPopup.className = 'ja-popup ja-apps-popup';
            this.appsPopup.setAttribute('role', 'dialog');
            this.appsPopup.setAttribute('aria-label', 'JoshAtticusID Apps');
            this.appsPopup.innerHTML = `
                <div class="ja-drag-handle-wrap" data-ja-drag-handle><div class="ja-drag-handle"></div></div>
                <div class="ja-apps-scroll"></div>
            `;
            document.body.appendChild(this.appsPopup);

            // Sign-out confirmation dialog
            this.confirmBackdrop = document.createElement('div');
            this.confirmBackdrop.className = 'ja-confirm-backdrop';
            this.confirmBackdrop.setAttribute('role', 'alertdialog');
            this.confirmBackdrop.setAttribute('aria-modal', 'true');
            this.confirmBackdrop.innerHTML = `
                <div class="ja-confirm-dialog">
                    <h3 class="ja-confirm-title" id="ja-confirm-title">Sign out of JoshAtticusID?</h3>
                    <p class="ja-confirm-body" id="ja-confirm-body">You will be signed out of your neubot session on this device.</p>
                    <div class="ja-confirm-actions">
                        <button type="button" class="ja-confirm-btn ja-confirm-cancel" id="ja-confirm-cancel">Cancel</button>
                        <button type="button" class="ja-confirm-btn ja-confirm-submit" id="ja-confirm-submit">Sign out</button>
                    </div>
                </div>
            `;
            document.body.appendChild(this.confirmBackdrop);

            this._attachSwipeToDismiss(this.accountPopup, null);
            this._attachSwipeToDismiss(this.appsPopup, this.appsPopup.querySelector('.ja-apps-scroll'));
        }

        _bindEvents() {
            this.appsBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (this.activePopup === 'apps') {
                    this.closeAll();
                } else {
                    this.openApps();
                }
            });

            this.accountBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (this.activePopup === 'account') {
                    this.closeAll();
                } else {
                    this.openAccount();
                }
            });

            this.scrim.addEventListener('click', () => this.closeAll());

            document.addEventListener('click', (e) => {
                if (!this.activePopup) return;
                if (this.confirmBackdrop.classList.contains('ja-open')) return;
                const popup = this.activePopup === 'account' ? this.accountPopup : this.appsPopup;
                if (
                    !popup.contains(e.target) &&
                    !this.appsBtn.contains(e.target) &&
                    !this.accountBtn.contains(e.target)
                ) {
                    this.closeAll();
                }
            });

            document.addEventListener('keydown', (e) => {
                if (e.key === 'Escape') {
                    if (this.confirmBackdrop.classList.contains('ja-open')) {
                        this.closeConfirmDialog();
                    } else if (this.activePopup) {
                        this.closeAll();
                    }
                }
            });

            window.addEventListener('resize', () => {
                if (this.activePopup) {
                    this._positionActivePopup();
                    this._updateScrim();
                }
            });

            // Confirm dialog buttons
            this.confirmBackdrop.addEventListener('click', (e) => {
                if (e.target === this.confirmBackdrop) {
                    this.closeConfirmDialog();
                }
            });
            this.confirmBackdrop.querySelector('#ja-confirm-cancel').addEventListener('click', () => {
                this.closeConfirmDialog();
            });
            this.confirmBackdrop.querySelector('#ja-confirm-submit').addEventListener('click', () => {
                window.location.href = '/logout';
            });
        }

        _attachSwipeToDismiss(popupEl, scrollEl) {
            let startY = 0;
            let currentY = 0;
            let dragging = false;

            popupEl.addEventListener('touchstart', (e) => {
                if (!isMobile() || !popupEl.classList.contains('ja-open')) return;
                if (e.touches.length !== 1) return;
                const scrollTop = scrollEl ? scrollEl.scrollTop : 0;
                const onHandle = Boolean(e.target.closest('[data-ja-drag-handle]'));
                if (scrollTop <= 0 || onHandle) {
                    startY = e.touches[0].clientY;
                    currentY = startY;
                    dragging = true;
                }
            }, { passive: true });

            popupEl.addEventListener('touchmove', (e) => {
                if (!dragging || !isMobile()) return;
                const scrollTop = scrollEl ? scrollEl.scrollTop : 0;
                const dy = e.touches[0].clientY - startY;
                if (dy > 0 && scrollTop <= 0) {
                    e.preventDefault();
                    currentY = e.touches[0].clientY;
                    popupEl.classList.add('ja-dragging');
                    popupEl.style.transform = `translateY(${dy}px)`;
                } else if (dy < 0) {
                    dragging = false;
                    popupEl.classList.remove('ja-dragging');
                    popupEl.style.transform = '';
                }
            }, { passive: false });

            const endDrag = () => {
                if (!dragging) return;
                dragging = false;
                const dy = currentY - startY;
                popupEl.classList.remove('ja-dragging');
                popupEl.style.transform = '';
                if (dy > 80) {
                    this.closeAll();
                }
            };

            popupEl.addEventListener('touchend', endDrag, { passive: true });
            popupEl.addEventListener('touchcancel', endDrag, { passive: true });
        }

        isJoshAtticusUser() {
            return Boolean(
                this.state.authenticated &&
                this.state.user &&
                String(this.state.user.provider || '').toLowerCase() === 'joshatticusid'
            );
        }

        updateUser(userInfo) {
            const prevAuth = this.state.authenticated;
            const prevUserId = this.state.user ? this.state.user.id : null;

            this.state.authenticated = Boolean(userInfo && userInfo.authenticated);
            this.state.user = (userInfo && userInfo.user) || null;
            this.state.accessToken = (userInfo && userInfo.joshatticus_access_token) || null;

            // Reset cached apps if user identity changed
            const nextUserId = this.state.user ? this.state.user.id : null;
            if (prevAuth !== this.state.authenticated || prevUserId !== nextUserId) {
                this.appsData = null;
                this.appsError = null;
            }

            if (this.headerAvatarImg) {
                const pic = this.state.authenticated && this.state.user && this.state.user.profile_pic
                    ? normalizeUrl(this.state.user.profile_pic)
                    : 'user-icon.svg';
                this.headerAvatarImg.src = pic;
                this.headerAvatarImg.alt = (this.state.authenticated && this.state.user && this.state.user.name) || 'Account';
            }

            if (this.activePopup === 'account') {
                this._renderAccountMenu();
            } else if (this.activePopup === 'apps') {
                this._renderAppsLauncher();
            }
        }

        _positionActivePopup() {
            const popup = this.activePopup === 'account' ? this.accountPopup : this.appsPopup;
            const trigger = this.activePopup === 'account' ? this.accountBtn : this.appsBtn;
            if (!popup || !trigger) return;

            if (isMobile()) {
                popup.style.top = '';
                popup.style.left = '';
                popup.style.right = '';
                return;
            }

            const rect = trigger.getBoundingClientRect();
            const popupWidth = this.activePopup === 'account' ? 316 : 332;
            const margin = 12;
            let left = rect.right - popupWidth;
            if (left < margin) left = margin;
            if (left + popupWidth > window.innerWidth - margin) {
                left = window.innerWidth - popupWidth - margin;
            }
            const top = Math.min(rect.bottom + 10, window.innerHeight - 120);

            popup.style.top = `${Math.round(top)}px`;
            popup.style.left = `${Math.round(left)}px`;
            popup.style.right = 'auto';
        }

        _updateScrim() {
            if (this.activePopup && isMobile()) {
                this.scrim.classList.add('ja-open');
            } else {
                this.scrim.classList.remove('ja-open');
            }
        }

        openAccount() {
            this.closeAll(false);
            this.activePopup = 'account';
            this._renderAccountMenu();
            this._positionActivePopup();
            this.accountBtn.classList.add('ja-active');
            this.accountBtn.setAttribute('aria-expanded', 'true');
            this._updateScrim();
            requestAnimationFrame(() => {
                this.accountPopup.classList.add('ja-open');
            });
        }

        openApps() {
            this.closeAll(false);
            this.activePopup = 'apps';
            this.editMode = false;
            this._positionActivePopup();
            this.appsBtn.classList.add('ja-active');
            this.appsBtn.setAttribute('aria-expanded', 'true');
            this._updateScrim();

            if (this.isJoshAtticusUser()) {
                if (!this.appsData && !this.appsLoading) {
                    this._fetchLauncherApps();
                } else {
                    this._renderAppsLauncher();
                }
            } else {
                this._renderAppsLauncher();
            }

            requestAnimationFrame(() => {
                this.appsPopup.classList.add('ja-open');
            });
        }

        closeAll(clearActive = true) {
            this.accountPopup.classList.remove('ja-open');
            this.appsPopup.classList.remove('ja-open');
            this.accountPopup.style.transform = '';
            this.appsPopup.style.transform = '';
            this.accountBtn.classList.remove('ja-active');
            this.appsBtn.classList.remove('ja-active');
            this.accountBtn.setAttribute('aria-expanded', 'false');
            this.appsBtn.setAttribute('aria-expanded', 'false');
            this.scrim.classList.remove('ja-open');
            if (clearActive) {
                this.activePopup = null;
            }
        }

        openConfirmDialog() {
            const titleEl = this.confirmBackdrop.querySelector('#ja-confirm-title');
            const bodyEl = this.confirmBackdrop.querySelector('#ja-confirm-body');
            if (this.isJoshAtticusUser()) {
                titleEl.textContent = 'Sign out of JoshAtticusID?';
                bodyEl.textContent = 'You will be signed out of your neubot session on this device.';
            } else {
                titleEl.textContent = 'Sign out?';
                bodyEl.textContent = 'You will be signed out of your neubot session on this device.';
            }
            this.confirmBackdrop.classList.add('ja-open');
        }

        closeConfirmDialog() {
            this.confirmBackdrop.classList.remove('ja-open');
        }

        _renderAccountMenu() {
            const container = this.accountPopup.querySelector('.ja-account-content');
            if (!container) return;

            // Case 1: Not signed in at all
            if (!this.state.authenticated || !this.state.user) {
                container.innerHTML = `
                    <div class="ja-account-top">
                        <span class="ja-account-email">Not signed in</span>
                        <button type="button" class="ja-close-btn" aria-label="Close" data-ja-close>
                            <span class="material-symbols-rounded">close</span>
                        </button>
                    </div>
                    <div class="ja-account-center">
                        <img class="ja-account-avatar ja-avatar-neutral" src="user-icon.svg" alt="User">
                        <h3 class="ja-account-greeting">Sign in to neubot</h3>
                    </div>
                    <div class="ja-account-actions">
                        <a href="/login" class="ja-pill-btn ja-pill-outlined">Sign in</a>
                    </div>
                `;
                this._bindAccountMenuActions(container);
                return;
            }

            const user = this.state.user;
            const name = user.name || 'User';
            const email = user.email || '';
            const avatar = user.profile_pic ? normalizeUrl(user.profile_pic) : 'user-icon.svg';

            // Case 2: Signed in with JoshAtticusID
            if (this.isJoshAtticusUser()) {
                container.innerHTML = `
                    <div class="ja-account-top">
                        <span class="ja-account-email" title="${escapeHtml(email)}">${escapeHtml(email)}</span>
                        <button type="button" class="ja-close-btn" aria-label="Close" data-ja-close>
                            <span class="material-symbols-rounded">close</span>
                        </button>
                    </div>
                    <div class="ja-account-center">
                        <img class="ja-account-avatar" src="${escapeHtml(avatar)}" alt="${escapeHtml(name)}" onerror="this.src='user-icon.svg'">
                        <h3 class="ja-account-greeting">Hi, ${escapeHtml(name)}!</h3>
                        <div class="ja-wordmark-row">
                            <img src="${CUBE_LOGO_URL}" alt="" aria-hidden="true">
                            <span class="ja-wordmark-text">JoshAtticusID</span>
                        </div>
                    </div>
                    <div class="ja-account-actions">
                        <a href="${MANAGE_URL}" target="_blank" rel="noopener noreferrer" class="ja-pill-btn ja-pill-outlined">
                            Manage your JoshAtticusID
                        </a>
                        <button type="button" class="ja-pill-btn ja-pill-subtle" data-ja-signout>
                            <span class="material-symbols-rounded">logout</span>
                            <span>Sign out</span>
                        </button>
                    </div>
                `;
                this._bindAccountMenuActions(container);
                return;
            }

            // Case 3: Signed in with another provider (Google / GitHub) — show only avatar, name, email, and Sign out
            container.innerHTML = `
                <div class="ja-account-top">
                    <span class="ja-account-email" title="${escapeHtml(email)}">${escapeHtml(email)}</span>
                    <button type="button" class="ja-close-btn" aria-label="Close" data-ja-close>
                        <span class="material-symbols-rounded">close</span>
                    </button>
                </div>
                <div class="ja-account-center">
                    <img class="ja-account-avatar ja-avatar-neutral" src="${escapeHtml(avatar)}" alt="${escapeHtml(name)}" onerror="this.src='user-icon.svg'">
                    <h3 class="ja-account-greeting">${escapeHtml(name)}</h3>
                </div>
                <div class="ja-account-actions">
                    <button type="button" class="ja-pill-btn ja-pill-subtle" data-ja-signout>
                        <span class="material-symbols-rounded">logout</span>
                        <span>Sign out</span>
                    </button>
                </div>
            `;
            this._bindAccountMenuActions(container);
        }

        _bindAccountMenuActions(container) {
            const closeBtn = container.querySelector('[data-ja-close]');
            if (closeBtn) {
                closeBtn.addEventListener('click', () => this.closeAll());
            }
            const signOutBtn = container.querySelector('[data-ja-signout]');
            if (signOutBtn) {
                signOutBtn.addEventListener('click', () => {
                    this.openConfirmDialog();
                });
            }
        }

        async _fetchLauncherApps() {
            this.appsLoading = true;
            this.appsError = null;
            this._renderAppsLauncher();

            try {
                const headers = {};
                if (this.state.accessToken) {
                    headers['Authorization'] = `Bearer ${this.state.accessToken}`;
                }

                const resp = await fetch(LAUNCHER_API, {
                    method: 'GET',
                    headers,
                    credentials: 'include'
                });

                if (resp.status === 401 || resp.status === 403) {
                    this.appsError = 'auth';
                    this.appsData = null;
                    return;
                }

                if (!resp.ok) {
                    this.appsError = 'network';
                    this.appsData = null;
                    return;
                }

                const data = await resp.json();
                if (data && data.error) {
                    this.appsError = 'auth';
                    this.appsData = null;
                    return;
                }

                const normalizeApp = (app) => ({
                    ...app,
                    id: String(app.id ?? app.name ?? ''),
                    icon: normalizeUrl(app.icon || ''),
                    signin_url: normalizeUrl(app.signin_url || ''),
                    url: normalizeUrl(app.url || ''),
                    website: normalizeUrl(app.website || '')
                });

                this.appsData = {
                    linked: Array.isArray(data.linked) ? data.linked.map(normalizeApp) : [],
                    featured: Array.isArray(data.featured) ? data.featured.map(normalizeApp) : []
                };
            } catch (err) {
                console.error('Failed to fetch JoshAtticusID launcher apps:', err);
                this.appsError = 'network';
                this.appsData = null;
            } finally {
                this.appsLoading = false;
                if (this.activePopup === 'apps') {
                    this._renderAppsLauncher();
                }
            }
        }

        _getSortedLinkedApps(linked) {
            const pinnedSet = new Set(this.prefs.pinned);
            const orderMap = new Map(this.prefs.order.map((id, idx) => [id, idx]));

            const compareBySort = (a, b) => {
                switch (this.prefs.sort) {
                    case 'added': {
                        const ta = a.created_at ? Date.parse(a.created_at) : 0;
                        const tb = b.created_at ? Date.parse(b.created_at) : 0;
                        if (tb !== ta) return tb - ta;
                        return (a.name || '').localeCompare(b.name || '');
                    }
                    case 'name':
                        return (a.name || '').localeCompare(b.name || '');
                    case 'custom': {
                        const ia = orderMap.has(a.id) ? orderMap.get(a.id) : Number.MAX_SAFE_INTEGER;
                        const ib = orderMap.has(b.id) ? orderMap.get(b.id) : Number.MAX_SAFE_INTEGER;
                        if (ia !== ib) return ia - ib;
                        return (a.name || '').localeCompare(b.name || '');
                    }
                    case 'recent':
                    default: {
                        const ta = a.last_used ? Date.parse(a.last_used) : 0;
                        const tb = b.last_used ? Date.parse(b.last_used) : 0;
                        if (tb !== ta) return tb - ta;
                        return (a.name || '').localeCompare(b.name || '');
                    }
                }
            };

            const pinnedApps = linked.filter((app) => pinnedSet.has(app.id));
            const unpinnedApps = linked.filter((app) => !pinnedSet.has(app.id));

            if (this.prefs.sort === 'custom') {
                pinnedApps.sort(compareBySort);
                unpinnedApps.sort(compareBySort);
            } else {
                pinnedApps.sort((a, b) => {
                    const ia = this.prefs.pinned.indexOf(a.id);
                    const ib = this.prefs.pinned.indexOf(b.id);
                    return ia - ib;
                });
                unpinnedApps.sort(compareBySort);
            }

            return [...pinnedApps, ...unpinnedApps];
        }

        _renderAppsLauncher() {
            const scrollEl = this.appsPopup.querySelector('.ja-apps-scroll');
            if (!scrollEl) return;

            // Not signed in with JoshAtticusID
            if (!this.isJoshAtticusUser()) {
                scrollEl.innerHTML = `
                    <div class="ja-launcher-state">
                        <div class="ja-launcher-state-icon">
                            <img src="${CUBE_LOGO_URL}" alt="" aria-hidden="true">
                        </div>
                        <p class="ja-launcher-state-text">Sign in with JoshAtticusID to access your apps</p>
                        <a href="/login/joshatticusid" class="ja-pill-btn ja-pill-outlined">Sign in with JoshAtticusID</a>
                    </div>
                `;
                return;
            }

            // Loading shimmer skeleton
            if (this.appsLoading) {
                const skeletons = Array.from({ length: 6 }, () => `
                    <div class="ja-skeleton-tile">
                        <div class="ja-skeleton-icon"></div>
                        <div class="ja-skeleton-label"></div>
                    </div>
                `).join('');
                scrollEl.innerHTML = `
                    <div class="ja-apps-section-header">
                        <span class="ja-apps-section-title">Your apps</span>
                    </div>
                    <div class="ja-apps-grid">${skeletons}</div>
                `;
                return;
            }

            // Invalid / expired token
            if (this.appsError === 'auth') {
                scrollEl.innerHTML = `
                    <div class="ja-launcher-state">
                        <div class="ja-launcher-state-icon">
                            <span class="material-symbols-rounded">lock_reset</span>
                        </div>
                        <h4 class="ja-launcher-state-title">Session expired</h4>
                        <p class="ja-launcher-state-text">Sign in with JoshAtticusID again to load your apps.</p>
                        <a href="/login/joshatticusid" class="ja-pill-btn ja-pill-outlined">Sign in again</a>
                    </div>
                `;
                return;
            }

            // Network error
            if (this.appsError === 'network') {
                scrollEl.innerHTML = `
                    <div class="ja-launcher-state">
                        <div class="ja-launcher-state-icon">
                            <span class="material-symbols-rounded">cloud_off</span>
                        </div>
                        <p class="ja-launcher-state-text">Could not load your apps right now.</p>
                        <button type="button" class="ja-pill-btn ja-pill-outlined" data-ja-retry>Try again</button>
                    </div>
                `;
                const retryBtn = scrollEl.querySelector('[data-ja-retry]');
                if (retryBtn) {
                    retryBtn.addEventListener('click', () => this._fetchLauncherApps());
                }
                return;
            }

            const linked = (this.appsData && this.appsData.linked) || [];
            const featured = (this.appsData && this.appsData.featured) || [];

            if (linked.length === 0 && featured.length === 0) {
                scrollEl.innerHTML = `
                    <div class="ja-launcher-state">
                        <div class="ja-launcher-state-icon">
                            <img src="${CUBE_LOGO_URL}" alt="" aria-hidden="true">
                        </div>
                        <p class="ja-launcher-state-text">No apps available yet.</p>
                    </div>
                `;
                return;
            }

            let html = '';

            // Linked ("Your apps") section — hide header completely if linked.length === 0
            if (linked.length > 0) {
                const sortedLinked = this._getSortedLinkedApps(linked);
                html += `
                    <div class="ja-apps-section-header">
                        <span class="ja-apps-section-title">Your apps</span>
                        <button type="button" class="ja-edit-toggle-btn ${this.editMode ? 'ja-editing' : ''}" id="ja-edit-toggle" aria-label="${this.editMode ? 'Done editing' : 'Edit apps'}" title="${this.editMode ? 'Done' : 'Edit apps'}">
                            <span class="material-symbols-rounded">${this.editMode ? 'check' : 'edit'}</span>
                        </button>
                    </div>
                `;

                if (this.editMode) {
                    html += `
                        <div class="ja-edit-toolbar">
                            <label class="ja-sort-label" for="ja-sort-select">Sort</label>
                            <select class="ja-sort-select" id="ja-sort-select">
                                <option value="recent" ${this.prefs.sort === 'recent' ? 'selected' : ''}>Most recently used</option>
                                <option value="added" ${this.prefs.sort === 'added' ? 'selected' : ''}>Most recently added</option>
                                <option value="name" ${this.prefs.sort === 'name' ? 'selected' : ''}>Name (A–Z)</option>
                                <option value="custom" ${this.prefs.sort === 'custom' ? 'selected' : ''}>Custom order</option>
                            </select>
                        </div>
                    `;
                }

                html += `<div class="ja-apps-grid" id="ja-linked-grid">`;
                sortedLinked.forEach((app, index) => {
                    html += this._renderAppTile(app, {
                        editable: this.editMode,
                        isPinned: this.prefs.pinned.includes(app.id),
                        index,
                        total: sortedLinked.length
                    });
                });
                html += `</div>`;
            }

            // Divider only if both linked and featured are present
            if (linked.length > 0 && featured.length > 0) {
                html += `<div class="ja-apps-divider"></div>`;
            }

            // Featured section
            if (featured.length > 0) {
                html += `
                    <div class="ja-apps-section-header">
                        <span class="ja-apps-section-title">Featured</span>
                    </div>
                    <div class="ja-apps-grid">
                        ${featured.map((app) => this._renderAppTile(app, { editable: false, isPinned: false })).join('')}
                    </div>
                `;
            }

            scrollEl.innerHTML = html;
            this._wireAppImages(scrollEl);
            this._wireLauncherInteractions(scrollEl);
        }

        _renderAppTile(app, { editable, isPinned, index = 0, total = 0 }) {
            const label = app.short_name || app.name || 'App';
            const fullName = app.name || label;
            const targetUrl = app.signin_url || app.website || app.url || '#';
            const iconUrl = app.icon || CUBE_LOGO_URL;

            if (editable) {
                return `
                    <div class="ja-app-tile ja-tile-editing" draggable="true" data-app-id="${escapeHtml(app.id)}" title="${escapeHtml(fullName)}">
                        <button type="button" class="ja-pin-btn ${isPinned ? 'ja-pinned' : ''}" data-ja-pin="${escapeHtml(app.id)}" aria-label="${isPinned ? 'Unpin' : 'Pin'}" title="${isPinned ? 'Unpin' : 'Pin to top'}">
                            <span class="material-symbols-rounded">keep</span>
                        </button>
                        <div class="ja-app-icon-wrap ja-icon-loading">
                            <img class="ja-app-icon" src="${escapeHtml(iconUrl)}" alt="${escapeHtml(fullName)}" draggable="false">
                        </div>
                        <span class="ja-app-label">${escapeHtml(label)}</span>
                        <div class="ja-reorder-controls">
                            <button type="button" class="ja-reorder-btn" data-ja-move-left="${escapeHtml(app.id)}" ${index === 0 ? 'disabled' : ''} aria-label="Move left">
                                <span class="material-symbols-rounded">chevron_left</span>
                            </button>
                            <button type="button" class="ja-reorder-btn" data-ja-move-right="${escapeHtml(app.id)}" ${index === total - 1 ? 'disabled' : ''} aria-label="Move right">
                                <span class="material-symbols-rounded">chevron_right</span>
                            </button>
                        </div>
                    </div>
                `;
            }

            return `
                <a class="ja-app-tile" href="${escapeHtml(targetUrl)}" title="${escapeHtml(fullName)}">
                    ${isPinned ? '<span class="ja-pinned-dot" aria-hidden="true"></span>' : ''}
                    <div class="ja-app-icon-wrap ja-icon-loading">
                        <img class="ja-app-icon" src="${escapeHtml(iconUrl)}" alt="${escapeHtml(fullName)}">
                    </div>
                    <span class="ja-app-label">${escapeHtml(label)}</span>
                </a>
            `;
        }

        _wireAppImages(root) {
            root.querySelectorAll('.ja-app-icon').forEach((img) => {
                const wrap = img.closest('.ja-app-icon-wrap');
                const markLoaded = () => {
                    img.classList.add('ja-loaded');
                    if (wrap) wrap.classList.remove('ja-icon-loading');
                };
                if (img.complete && img.naturalWidth > 0) {
                    markLoaded();
                } else {
                    img.addEventListener('load', markLoaded, { once: true });
                    img.addEventListener('error', () => {
                        img.src = CUBE_LOGO_URL;
                        markLoaded();
                    }, { once: true });
                }
            });
        }

        _wireLauncherInteractions(root) {
            const editBtn = root.querySelector('#ja-edit-toggle');
            if (editBtn) {
                editBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    this.editMode = !this.editMode;
                    this._renderAppsLauncher();
                });
            }

            const sortSelect = root.querySelector('#ja-sort-select');
            if (sortSelect) {
                sortSelect.addEventListener('change', (e) => {
                    this.prefs.sort = e.target.value;
                    savePrefs(this.prefs);
                    this._renderAppsLauncher();
                });
            }

            if (!this.editMode) return;

            // Pin buttons
            root.querySelectorAll('[data-ja-pin]').forEach((btn) => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const appId = btn.getAttribute('data-ja-pin');
                    const idx = this.prefs.pinned.indexOf(appId);
                    if (idx >= 0) {
                        this.prefs.pinned.splice(idx, 1);
                    } else {
                        this.prefs.pinned.push(appId);
                    }
                    savePrefs(this.prefs);
                    this._renderAppsLauncher();
                });
            });

            // Reorder buttons
            root.querySelectorAll('[data-ja-move-left]').forEach((btn) => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    this._moveApp(btn.getAttribute('data-ja-move-left'), -1);
                });
            });
            root.querySelectorAll('[data-ja-move-right]').forEach((btn) => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    this._moveApp(btn.getAttribute('data-ja-move-right'), 1);
                });
            });

            // Drag and drop
            const tiles = root.querySelectorAll('#ja-linked-grid .ja-app-tile[draggable="true"]');
            tiles.forEach((tile) => {
                tile.addEventListener('dragstart', (e) => {
                    this.draggedAppId = tile.getAttribute('data-app-id');
                    if (e.dataTransfer) {
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', this.draggedAppId);
                    }
                });

                tile.addEventListener('dragover', (e) => {
                    e.preventDefault();
                    if (tile.getAttribute('data-app-id') !== this.draggedAppId) {
                        tile.classList.add('ja-drag-over');
                    }
                });

                tile.addEventListener('dragleave', () => {
                    tile.classList.remove('ja-drag-over');
                });

                tile.addEventListener('drop', (e) => {
                    e.preventDefault();
                    tile.classList.remove('ja-drag-over');
                    const targetId = tile.getAttribute('data-app-id');
                    if (this.draggedAppId && targetId && this.draggedAppId !== targetId) {
                        this._reorderDrop(this.draggedAppId, targetId);
                    }
                    this.draggedAppId = null;
                });

                tile.addEventListener('dragend', () => {
                    this.draggedAppId = null;
                    tiles.forEach((t) => t.classList.remove('ja-drag-over'));
                });
            });
        }

        _moveApp(appId, delta) {
            if (!this.appsData || !this.appsData.linked) return;
            const currentOrder = this._getSortedLinkedApps(this.appsData.linked).map((a) => a.id);
            const idx = currentOrder.indexOf(appId);
            const targetIdx = idx + delta;
            if (idx < 0 || targetIdx < 0 || targetIdx >= currentOrder.length) return;

            [currentOrder[idx], currentOrder[targetIdx]] = [currentOrder[targetIdx], currentOrder[idx]];
            this.prefs.sort = 'custom';
            this.prefs.order = currentOrder;
            savePrefs(this.prefs);
            this._renderAppsLauncher();
        }

        _reorderDrop(sourceId, targetId) {
            if (!this.appsData || !this.appsData.linked) return;
            const currentOrder = this._getSortedLinkedApps(this.appsData.linked).map((a) => a.id);
            const fromIdx = currentOrder.indexOf(sourceId);
            const toIdx = currentOrder.indexOf(targetId);
            if (fromIdx < 0 || toIdx < 0) return;

            currentOrder.splice(fromIdx, 1);
            currentOrder.splice(toIdx, 0, sourceId);
            this.prefs.sort = 'custom';
            this.prefs.order = currentOrder;
            savePrefs(this.prefs);
            this._renderAppsLauncher();
        }
    }

    document.addEventListener('DOMContentLoaded', () => {
        window.joshAtticusUI = new JoshAtticusUI();
        if (window.__pendingJoshAtticusUserInfo) {
            window.joshAtticusUI.updateUser(window.__pendingJoshAtticusUserInfo);
            delete window.__pendingJoshAtticusUserInfo;
        }
    });
})();
