import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import AppLayout from './components/AppLayout.jsx';
import SoundAlerts from './components/SoundAlerts.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { ChatProvider } from './context/ChatContext.jsx';
import { HiveProvider } from './context/HiveContext.jsx';
import { PreferencesProvider } from './context/PreferencesContext.jsx';
import AuthPage from './pages/AuthPage.jsx';
import ChatPage from './pages/ChatPage.jsx';
import CommunityPage from './pages/CommunityPage.jsx';
import ExplorePage from './pages/ExplorePage.jsx';
import ForgotPasswordPage from './pages/ForgotPasswordPage.jsx';
import HomePage from './pages/HomePage.jsx';
import PostDetailPage from './pages/PostDetailPage.jsx';
import ProfilePage from './pages/ProfilePage.jsx';
import SearchPage from './pages/SearchPage.jsx';
import SettingsPage from './pages/SettingsPage.jsx';
import SubmitPage from './pages/SubmitPage.jsx';

function AppRoutes() {
  const { pathname } = useLocation();
  const isAuthPage =
    pathname === '/login' || pathname === '/signup' || pathname === '/forgot-password';

  if (isAuthPage) {
    return (
      <div className="auth-app-shell bg-hive-canvas">
        <Routes>
          <Route path="/login" element={<AuthPage mode="login" />} />
          <Route path="/signup" element={<AuthPage mode="signup" />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        </Routes>
      </div>
    );
  }

  return (
    <AppLayout>
      <Routes>
        <Route path="/" element={<HomePage key="home" mode="home" />} />
        <Route path="/popular" element={<HomePage key="popular" mode="popular" />} />
        <Route path="/saved" element={<HomePage key="saved" mode="saved" />} />
        <Route path="/explore" element={<ExplorePage />} />
        <Route path="/search" element={<SearchPage />} />
        <Route path="/submit" element={<SubmitPage />} />
        <Route path="/post/:postId" element={<PostDetailPage />} />
        <Route path="/h/:communityName" element={<CommunityPage />} />
        <Route path="/u/:username" element={<ProfilePage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/chat" element={<ChatPage />} />
        <Route path="/chat/new/:username" element={<ChatPage />} />
        <Route path="/chat/:conversationId" element={<ChatPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppLayout>
  );
}

export default function App() {
  return (
    <PreferencesProvider>
      <AuthProvider>
        <ChatProvider>
          <SoundAlerts />
          <HiveProvider>
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </HiveProvider>
        </ChatProvider>
      </AuthProvider>
    </PreferencesProvider>
  );
}
