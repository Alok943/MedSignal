import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';

const NAV_LINKS = [
  { label: 'Dashboard',   to: '/' },
  { label: 'Diagnostics', to: '/analysis' },
  { label: 'Demo Cases',  to: '/demo' },
  { label: 'Agents',      to: '/agents' },
];

export default function TopNavBar() {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);

  // Start each page at the top
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);

  return (
    <nav className="fixed top-0 left-0 w-full z-50 flex justify-between items-center px-4 md:px-6 h-16 bg-[#050d1a]/80 backdrop-blur-md border-b border-[#7a90b0]/20">
      <Link to="/" className="flex items-center gap-2 text-xl font-black text-[#ED1C24] tracking-tighter" style={{ textDecoration:'none' }}>
        <span className="material-symbols-outlined" style={{ fontVariationSettings: "'FILL' 1" }}>
          medical_services
        </span>
        MEDSIGNAL
      </Link>

      <div className="hidden lg:flex items-center gap-8">
        {NAV_LINKS.map((item) => {
          const active = pathname === item.to;
          return (
            <Link
              key={item.label}
              to={item.to}
              style={{ textDecoration: 'none' }}
              className={[
                "font-['Space_Grotesk'] uppercase tracking-wider text-xs px-2 py-1 transition-colors duration-100",
                active
                  ? 'text-white border-b border-[#ED1C24]'
                  : 'text-[#7a90b0] opacity-70 hover:text-[#00d4ff] hover:bg-[#0f1e35]',
              ].join(' ')}
            >
              {item.label}
            </Link>
          );
        })}
      </div>

      <div className="flex items-center gap-2">
        <Link to="/analysis" style={{ textDecoration:'none' }}>
          <button className="bg-[#ED1C24] text-white px-4 py-2 font-['Space_Grotesk'] uppercase tracking-wider text-xs flex items-center gap-2 transition-all duration-200 hover:[text-shadow:0_0_10px_rgba(255,255,255,0.85)]">
            Try It Now
            <span className="material-symbols-outlined text-[14px]">arrow_forward</span>
          </button>
        </Link>
        <button
          type="button"
          className="lg:hidden flex items-center justify-center w-11 h-11 text-[#d3e4ff]"
          aria-label={open ? 'Close menu' : 'Open menu'}
          aria-expanded={open}
          onClick={() => setOpen(o => !o)}
        >
          <span className="material-symbols-outlined">{open ? 'close' : 'menu'}</span>
        </button>
      </div>

      {open && (
        <div className="lg:hidden absolute top-16 left-0 w-full flex flex-col bg-[#050d1a] border-b border-[#7a90b0]/20">
          {NAV_LINKS.map((item) => (
            <Link
              key={item.label}
              to={item.to}
              onClick={() => setOpen(false)}
              style={{ textDecoration: 'none' }}
              className={`font-['Space_Grotesk'] uppercase tracking-wider text-sm px-6 py-4 border-t border-[#7a90b0]/10 ${pathname === item.to ? 'text-white border-l-2 border-l-[#ED1C24]' : 'text-[#7a90b0]'}`}
            >
              {item.label}
            </Link>
          ))}
        </div>
      )}
    </nav>
  );
}