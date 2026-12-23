import React from 'react';
import { Link } from 'react-router-dom';

export default function Footer() {
  return (
    <footer className="bg-[#050d1a] border-t border-[#7a90b0]/20 w-full py-8 px-6 flex flex-col md:flex-row justify-between items-center gap-4 mt-auto z-10 relative">
      <div className="text-[#ED1C24] font-bold font-['JetBrains_Mono'] text-[10px] tracking-tight uppercase">
        © 2026 MEDSIGNAL
      </div>
      <div className="flex flex-wrap justify-center gap-4 md:gap-6">
        <a href="https://github.com/Alok943/MedSignal" target="_blank" rel="noreferrer"
          className="font-['JetBrains_Mono'] text-[10px] tracking-tight text-[#7a90b0] hover:text-white transition-colors uppercase">
          GitHub Repository
        </a>
        <a href="https://github.com/Alok943/MedSignal#readme" target="_blank" rel="noreferrer"
          className="font-['JetBrains_Mono'] text-[10px] tracking-tight text-[#7a90b0] hover:text-white transition-colors uppercase">
          Documentation
        </a>
        <Link to="/agents"
          className="font-['JetBrains_Mono'] text-[10px] tracking-tight text-[#7a90b0] hover:text-white transition-colors uppercase">
          System Status
        </Link>
      </div>
    </footer>
  );
}