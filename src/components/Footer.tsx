import React from "react";
import { Phone, MapPin, Share2, Shield, Lock, FileCheck } from "lucide-react";
import CineVenueLogo from "./CineVenueLogo";
import { InfoModalType } from "./InfoModal";

export interface FooterProps {
  onOpenInfo?: (type: "about" | "privacy" | "terms" | "refund" | "cookie" | "user-agreement" | "contact") => void;
  onOpenRental?: () => void;
  onOpenAdmin?: () => void;
  onShare?: () => void;
}

export default function Footer({ onOpenInfo, onOpenRental, onOpenAdmin, onShare }: FooterProps = {}) {
  const handleOpenInfoSafe = (type: any) => {
    if (onOpenInfo) {
      onOpenInfo(type);
    } else {
      window.location.href = `/?info=${type}`;
    }
  };

  const handleShareSafe = () => {
    if (onShare) {
      onShare();
    } else {
      navigator.clipboard.writeText(window.location.origin);
      alert("Platform link copied to clipboard!");
    }
  };
  return (
    <footer className="bg-[#FAF7F2] dark:bg-[#0A0A0B] border-t border-[#E5DED1] dark:border-white/10 py-16 px-6 md:px-12 relative z-10 transition-colors">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row justify-between items-start md:items-end gap-12">
        
        {/* Left column */}
        <div className="flex flex-col gap-4 text-left">
          <CineVenueLogo size="lg" />

          <div className="flex items-center gap-2.5 text-xs text-text-secondary">
            <Phone className="w-4 h-4 text-gold flex-shrink-0" />
            <span>Concierge Direct: +91 84658 70811</span>
          </div>

          <div className="flex items-center gap-2.5 text-xs text-text-secondary">
            <MapPin className="w-4 h-4 text-gold flex-shrink-0" />
            <span>Guntur, Andhra Pradesh, India — 522001</span>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-text-muted mt-2 font-mono">
            <Lock className="w-3.5 h-3.5 text-gold/70" />
            <span>DPDP Act (India) Compliant • SSL Encrypted</span>
          </div>

          <span className="text-[10px] tracking-wide text-gray-500 dark:text-white/50 mt-2 block font-sans">
            © 2026 CineVenue Private Capital. All rights reserved.
          </span>
          <span className="text-[9px] uppercase tracking-[0.25em] text-gold/80 mt-0.5 block font-mono">
            Designed by ATS
          </span>
        </div>

        {/* Right column: navigational links & triggers */}
        <div className="flex flex-col items-start md:items-end gap-5">
          {/* Main Legal & Compliance Group */}
          <div className="flex flex-wrap gap-x-6 gap-y-3 text-[11px] uppercase tracking-[0.15em] font-medium text-gray-800 dark:text-white/80">
            <button
              onClick={() => handleOpenInfoSafe("privacy")}
              className="hover:text-gold transition-colors cursor-pointer"
            >
              Privacy Statement
            </button>
            <button
              onClick={() => handleOpenInfoSafe("terms")}
              className="hover:text-gold transition-colors cursor-pointer"
            >
              Terms & Conditions
            </button>
            <button
              onClick={() => handleOpenInfoSafe("refund")}
              className="hover:text-gold transition-colors cursor-pointer"
            >
              Refund Policy
            </button>
            <button
              onClick={() => handleOpenInfoSafe("cookie")}
              className="hover:text-gold transition-colors cursor-pointer"
            >
              Cookie Policy
            </button>
            <button
              onClick={() => handleOpenInfoSafe("user-agreement")}
              className="hover:text-gold transition-colors cursor-pointer"
            >
              User Agreement
            </button>
          </div>

          {/* Secondary Navigational links */}
          <div className="flex flex-wrap gap-x-6 gap-y-3 text-[11px] uppercase tracking-[0.15em] font-medium text-gray-600 dark:text-white/70">
            <button
              onClick={() => handleOpenInfoSafe("about")}
              className="hover:text-gold transition-colors cursor-pointer"
            >
              About CineVenue
            </button>
            <button
              onClick={() => handleOpenInfoSafe("contact")}
              className="hover:text-gold transition-colors cursor-pointer"
            >
              Concierge Contact
            </button>
            <button
              onClick={() => window.location.href = "/cinecoins"}
              className="hover:text-gold transition-colors cursor-pointer text-[#8B6124] dark:text-amber-400 font-bold"
            >
              🪙 CineCoins Loyalty
            </button>
            <button
              onClick={() => window.location.href = "/account"}
              className="hover:text-gold transition-colors cursor-pointer"
            >
              My Account
            </button>
            <button
              onClick={() => window.location.href = "/settings"}
              className="hover:text-gold transition-colors cursor-pointer"
            >
              Settings
            </button>
            <button
              onClick={() => window.location.href = "/submit-proposal"}
              className="hover:text-gold transition-colors cursor-pointer text-text-primary font-semibold"
            >
              Submit Proposal
            </button>
            <button
              onClick={onOpenRental}
              className="hover:text-gold transition-colors cursor-pointer text-gold"
            >
              Host Your Screen
            </button>
          </div>
        </div>
      </div>

      {/* Floating Action Share Button */}
      <button
        onClick={handleShareSafe}
        className="home-share-button fixed bottom-6 right-6 z-40 w-14 h-14 rounded-full bg-[#D9B43B] hover:bg-[#C9A52E] active:bg-[#B99525] border border-transparent text-[#19283D] dark:bg-gold dark:hover:bg-gold-light dark:border-gold dark:text-dark-bg flex items-center justify-center cursor-pointer shadow-xl shadow-[#D9B43B]/25 dark:shadow-gold/30 hover:scale-110 active:scale-95 transition-all duration-200"
        title="Share CineVenue"
      >
        <Share2 className="w-5 h-5 stroke-[2.5]" />
      </button>
    </footer>
  );
}
