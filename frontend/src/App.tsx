import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { AppShell } from './components/AppShell';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { ProjectsPage } from './pages/ProjectsPage';
import { ProjectDetailPage } from './pages/ProjectDetailPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { ReceiptsPage } from './pages/ReceiptsPage';
import { CommissionsPage } from './pages/CommissionsPage';
import { DirectoryPage } from './pages/DirectoryPage';
import { DataToolsPage } from './pages/DataToolsPage';
import { SettingsPage } from './pages/SettingsPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isLoading } = useAuth();
  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-xs" style={{ color: 'var(--c-text-3)' }}>
        正在校验登录状态...
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
};

const DashboardRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { hasRole } = useAuth();
  if (!hasRole('boss', 'finance', 'hr')) return <Navigate to="/projects" replace />;
  return <>{children}</>;
};

const BossOnlyRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { hasRole } = useAuth();
  if (!hasRole('boss')) {
    return <Navigate to={hasRole('finance', 'hr') ? '/' : '/projects'} replace />;
  }
  return <>{children}</>;
};

export const App: React.FC = () => {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route
                path="/"
                element={
                  <ProtectedRoute>
                    <AppShell />
                  </ProtectedRoute>
                }
              >
                <Route
                  index
                  element={
                    <DashboardRoute>
                      <DashboardPage />
                    </DashboardRoute>
                  }
                />
                <Route path="projects" element={<ProjectsPage />} />
                <Route path="projects/:id" element={<ProjectDetailPage />} />
                <Route path="payments" element={<PaymentsPage />} />
                <Route path="receipts" element={<ReceiptsPage />} />
                <Route path="commissions" element={<CommissionsPage />} />
                <Route path="directory" element={<DirectoryPage />} />
                <Route path="data-tools" element={<DataToolsPage />} />
                <Route
                  path="settings"
                  element={
                    <BossOnlyRoute>
                      <SettingsPage />
                    </BossOnlyRoute>
                  }
                />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
};

export default App;
