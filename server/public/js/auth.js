// Authentication Module
const Auth = {
    TOKEN_KEY: 'access_token',
    REFRESH_KEY: 'refresh_token',
    USER_KEY: 'user_data',

    // Store tokens
    setTokens(accessToken, refreshToken) {
        localStorage.setItem(this.TOKEN_KEY, accessToken);
        if (refreshToken) {
            localStorage.setItem(this.REFRESH_KEY, refreshToken);
        }
    },

    // Get access token
    getToken() {
        return localStorage.getItem(this.TOKEN_KEY);
    },

    // Get refresh token
    getRefreshToken() {
        return localStorage.getItem(this.REFRESH_KEY);
    },

    // Store user data
    setUser(user) {
        localStorage.setItem(this.USER_KEY, JSON.stringify(user));
    },

    // Get user data
    getUser() {
        const data = localStorage.getItem(this.USER_KEY);
        return data ? JSON.parse(data) : null;
    },

    // Check if authenticated
    isAuthenticated() {
        return !!this.getToken();
    },

    // Clear all auth data
    clearAuth() {
        localStorage.removeItem(this.TOKEN_KEY);
        localStorage.removeItem(this.REFRESH_KEY);
        localStorage.removeItem(this.USER_KEY);
    },

    // Login
    async login(username, password) {
        let response;
        try {
            response = await fetch('/api/auth/login', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ username, password })
            });
        } catch (networkError) {
            throw new Error('Impossible de contacter le serveur');
        }

        let data;
        try {
            data = await response.json();
        } catch (e) {
            throw new Error('Réponse invalide du serveur');
        }

        if (!data.success) {
            throw new Error(data.message || 'Échec de connexion');
        }

        this.setTokens(data.data.accessToken, data.data.refreshToken);
        this.setUser(data.data.user);

        return data.data.user;
    },

    // Logout
    async logout() {
        const refreshToken = this.getRefreshToken();

        try {
            await fetch('/api/auth/logout', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ refreshToken })
            });
        } catch (e) {
            // Ignore logout errors
        }

        this.clearAuth();
        window.location.href = '/';
    },

    // Refresh token
    async refreshToken() {
        const refreshToken = this.getRefreshToken();

        if (!refreshToken) {
            throw new Error('No refresh token');
        }

        const response = await fetch('/api/auth/refresh', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ refreshToken })
        });

        const data = await response.json();

        if (!data.success) {
            this.clearAuth();
            throw new Error(data.message || 'Token refresh failed');
        }

        this.setTokens(data.data.accessToken);
        return data.data.accessToken;
    },

    // Make authenticated request
    async request(url, options = {}) {
        let token = this.getToken();

        if (!token) {
            this.clearAuth();
            window.location.href = '/';
            throw new Error('Not authenticated');
        }

        // Add auth header
        options.headers = {
            ...options.headers,
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json'
        };

        let response;
        try {
            response = await fetch(url, options);
        } catch (networkError) {
            console.error('Network error:', networkError);
            throw new Error('Erreur réseau - vérifiez la connexion au serveur');
        }

        // If token expired, try to refresh
        if (response.status === 401) {
            let data;
            try {
                data = await response.clone().json();
            } catch (e) {
                data = {};
            }

            console.error('401 Error:', data);

            if (data.code === 'TOKEN_EXPIRED') {
                try {
                    token = await this.refreshToken();
                    options.headers['Authorization'] = `Bearer ${token}`;
                    response = await fetch(url, options);
                } catch (e) {
                    console.error('Refresh token failed:', e);
                    // Don't redirect, just throw error
                    throw new Error('Session expirée - veuillez vous reconnecter');
                }
            } else {
                console.error('Auth failed, code:', data.code, 'message:', data.message);
                // Don't redirect automatically, let the user see the error
                throw new Error(data.message || 'Authentification échouée: ' + (data.code || 'unknown'));
            }
        }

        // Don't redirect on server errors (500), just let the caller handle it
        if (response.status >= 500) {
            const errorData = await response.clone().json().catch(() => ({}));
            console.error('Server error:', response.status, errorData);
            throw new Error(errorData.message || 'Erreur serveur - vérifiez que MySQL est démarré');
        }

        return response;
    },

    // GET request helper
    async get(url) {
        const response = await this.request(url);
        return response.json();
    },

    // POST request helper
    async post(url, data) {
        const response = await this.request(url, {
            method: 'POST',
            body: JSON.stringify(data)
        });
        return response.json();
    },

    // PUT request helper
    async put(url, data) {
        const response = await this.request(url, {
            method: 'PUT',
            body: JSON.stringify(data)
        });
        return response.json();
    },

    // DELETE request helper
    async delete(url) {
        const response = await this.request(url, {
            method: 'DELETE'
        });
        return response.json();
    }
};

// Make Auth available globally
window.Auth = Auth;
