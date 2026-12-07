import { Outlet, Link } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { Button } from '@/components/ui/button';

const DefaultFallback = () => (
  <div className="fixed inset-0 flex items-center justify-center">
    <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin" />
  </div>
);

function NoAccess() {
  const { user, logout } = useAuth();
  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4">
      <div className="w-full max-w-md bg-card rounded-2xl border border-border p-8 text-center">
        <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-muted mb-4">
          <ShieldAlert className="w-7 h-7 text-primary" aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-bold text-foreground mb-2">Sin acceso</h1>
        <p className="text-sm text-muted-foreground mb-6">
          La cuenta {user?.email} no tiene permisos de administración. Si deberías tenerlos,
          pide a un administrador del museo que te agregue.
        </p>
        <div className="flex justify-center gap-2">
          <Button asChild variant="outline"><Link to="/">Volver al sitio</Link></Button>
          <Button onClick={logout}>Cerrar sesión</Button>
        </div>
      </div>
    </div>
  );
}

export default function ProtectedRoute({ fallback = <DefaultFallback />, unauthenticatedElement, requireAdmin = false }) {
  const { isAuthenticated, isAdmin, isLoadingAuth } = useAuth();

  if (isLoadingAuth) return fallback;
  if (!isAuthenticated) return unauthenticatedElement;
  if (requireAdmin && !isAdmin) return <NoAccess />;

  return <Outlet />;
}
