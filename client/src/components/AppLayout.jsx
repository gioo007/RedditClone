import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import FeedbackModal from './FeedbackModal.jsx';
import Navbar from './Navbar.jsx';
import Sidebar from './Sidebar.jsx';
import ToastContainer from './ToastContainer.jsx';

export default function AppLayout({ children }) {
  const { pathname } = useLocation();
  const isChatRoute = pathname.startsWith('/chat');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  return (
    <div className="min-h-[100dvh] bg-hive-canvas text-hive-ink">
      <Navbar
        onOpenMobileMenu={() => setMobileMenuOpen(true)}
        onOpenFeedback={() => setFeedbackOpen(true)}
      />
      <div className="mx-auto flex max-w-[1400px]">
        <Sidebar
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
          onOpenFeedback={() => setFeedbackOpen(true)}
        />
        <div
          className={
            isChatRoute
              ? 'min-w-0 flex-1 p-0 md:px-6 md:py-5 lg:px-7'
              : 'min-w-0 flex-1 px-3 py-4 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] sm:px-6 sm:py-5 lg:px-7'
          }
        >
          {children}
        </div>
      </div>
      {feedbackOpen && <FeedbackModal onClose={() => setFeedbackOpen(false)} />}
      <ToastContainer />
    </div>
  );
}
