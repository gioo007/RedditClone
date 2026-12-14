import { useState } from 'react';
import Navbar from './Navbar.jsx';
import Sidebar from './Sidebar.jsx';
import ToastContainer from './ToastContainer.jsx';

export default function AppLayout({ children }) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <div className="min-h-screen bg-hive-canvas text-hive-ink">
      <Navbar onOpenMobileMenu={() => setMobileMenuOpen(true)} />
      <div className="mx-auto flex max-w-[1400px]">
        <Sidebar mobileOpen={mobileMenuOpen} onCloseMobile={() => setMobileMenuOpen(false)} />
        <div className="min-w-0 flex-1 px-3 py-5 sm:px-6 lg:px-7">{children}</div>
      </div>
      <ToastContainer />
    </div>
  );
}
