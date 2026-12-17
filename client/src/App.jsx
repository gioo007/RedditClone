import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import AppLayout from './components/AppLayout.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { HiveProvider } from './context/HiveContext.jsx';
import { PreferencesProvider } from './context/PreferencesContext.jsx';
import AuthPage from './pages/AuthPage.jsx';
import CommunityPage from './pages/CommunityPage.jsx';
import ExplorePage from './pages/ExplorePage.jsx';
import HomePage from './pages/HomePage.jsx';
import PostDetailPage from './pages/PostDetailPage.jsx';
import ProfilePage from './pages/ProfilePage.jsx';
import SearchPage from './pages/SearchPage.jsx';
import SettingsPage from './pages/SettingsPage.jsx';
import SubmitPage from './pages/SubmitPage.jsx';

function AppRoutes() {
  const { pathname } = useLocation();
  const isAuthPage = pathname === '/login' || pathname === '/signup';

  if (isAuthPage) {
    return (
      <div className="auth-app-shell bg-hive-canvas">
        <Routes>
          <Route path="/login" element={<AuthPage mode="login" />} />
          <Route path="/signup" element={<AuthPage mode="signup" />} />
        </Routes>
      </div>
    );
  }

  return (
    <AppLayout>
      <Routes>
        <Route path="/" element={<HomePage mode="home" />} />
        <Route path="/popular" element={<HomePage mode="popular" />} />
        <Route path="/saved" element={<HomePage mode="saved" />} />
        <Route path="/explore" element={<ExplorePage />} />
        <Route path="/search" element={<SearchPage />} />
        <Route path="/submit" element={<SubmitPage />} />
        <Route path="/post/:postId" element={<PostDetailPage />} />
        <Route path="/h/:communityName" element={<CommunityPage />} />
        <Route path="/u/:username" element={<ProfilePage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppLayout>
  );
}

export default function App() {
  return (
    <PreferencesProvider>
      <AuthProvider>
        <HiveProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </HiveProvider>
      </AuthProvider>
    </PreferencesProvider>
  );
}
