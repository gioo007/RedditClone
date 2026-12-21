import { useState } from 'react';
import FeedbackModal from './FeedbackModal.jsx';
import Navbar from './Navbar.jsx';
import Sidebar from './Sidebar.jsx';
import ToastContainer from './ToastContainer.jsx';

export default function AppLayout({ children }) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  return (
    <div className="min-h-screen bg-hive-canvas text-hive-ink">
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
        <div className="min-w-0 flex-1 px-3 py-5 sm:px-6 lg:px-7">{children}</div>
      </div>
      {feedbackOpen && <FeedbackModal onClose={() => setFeedbackOpen(false)} />}
      <ToastContainer />
    </div>
  );
}
