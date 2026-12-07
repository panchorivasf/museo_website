import React, { createContext, useState, useContext, useEffect } from 'react';
import { supabase } from '@/api/supabaseClient';

const AuthContext = createContext();

// Whether the signed-in user is listed in admin_users. Being logged in is not
// enough to use the admin panel: anyone can create an account.
async function checkAdmin(user) {
  if (!user) return false;
  const { data, error } = await supabase.rpc('is_admin');
  if (error) {
    // Before the admin_roles migration has run there is no is_admin(): keep the
    // old behaviour (any account) so the panel isn't locked while setting up.
    if (error.code === 'PGRST202') return true;
    console.error('is_admin failed', error.message);
    return false;
  }
  return data === true;
}

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const apply = async (session) => {
      const u = session?.user ?? null;
      const admin = await checkAdmin(u);
      if (cancelled) return;
      setUser(u);
      setIsAuthenticated(!!u);
      setIsAdmin(admin);
      setIsLoadingAuth(false);
    };

    supabase.auth.getSession().then(({ data: { session } }) => apply(session));

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        window.location.href = '/reset-password';
        return;
      }
      // Token refreshes don't change who the user is; skip the round trip.
      if (event === 'TOKEN_REFRESHED') return;
      // Don't await inside the callback: supabase-js holds a lock while it runs.
      setTimeout(() => apply(session), 0);
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, []);

  const logout = async () => {
    await supabase.auth.signOut();
    window.location.href = '/';
  };

  return (
    <AuthContext.Provider value={{ user, isAuthenticated, isAdmin, isLoadingAuth, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
