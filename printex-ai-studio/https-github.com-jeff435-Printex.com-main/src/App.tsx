/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, ReactNode } from 'react';
import { 
  LayoutDashboard, 
  Package, 
  PlusSquare, 
  BarChart3, 
  FileText, 
  Settings, 
  Search, 
  Bell, 
  HelpCircle,
  TrendingUp,
  AlertTriangle,
  XCircle,
  Layers,
  ChevronRight,
  Send,
  MessageSquare,
  Sparkles,
  MoreVertical,
  ArrowUpRight,
  ArrowDownRight,
  FileDown,
  Info,
  History,
  Clock,
  Printer,
  AlertCircle,
  Paperclip,
  FileCheck,
  ShieldCheck,
  FileUp,
  Upload,
  Zap,
  Check
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { io } from 'socket.io-client';
import { 
  enhanceInvoiceParsing, 
  isAiReady, 
  suggestPartNumber as aiSuggestPN, 
  suggestItemCorrections as aiEnhanceDesc,
  continueChat as aiChat,
  enhanceSearchRelevance as aiSearchEnhance
} from './services/geminiService';
import { auth, googleProvider } from './lib/firebase';
import { signInWithPopup, signOut } from 'firebase/auth';
import { LogOut, LogIn, UserPlus, User as UserIcon } from 'lucide-react';

const socket = io();

// --- Types ---

interface HistoryEntry {
  id: string;
  date: string;
  action: 'Restock' | 'Dispatch' | 'Adjustment' | 'Creation';
  quantity: number;
  user: string;
  note: string;
}

interface Part {
  id: string;
  partNumber: string;
  description: string;
  warehouse: string;
  status: 'In Stock' | 'Low Stock' | 'Out of Stock';
  lastAction: string;
  quantity: number;
  priceKsh: number;
  priceUsd: number;
  category: string;
  image?: string;
  imageFallback?: string;
  history: HistoryEntry[];
}

interface UserSettings {
  profile: {
    name: string;
    email: string;
    phone: string;
    avatar: string;
  };
  theme: 'light' | 'dark';
  notifications: {
    email: boolean;
    push: boolean;
    sound: boolean;
  };
  display: {
    itemsPerPage: 10 | 25 | 50 | 100;
    defaultView: 'Table' | 'Card';
  };
}

const DEFAULT_SETTINGS: UserSettings = {
  profile: {
    name: '',
    email: '',
    phone: '',
    avatar: '',
  },
  theme: 'light',
  notifications: {
    email: true,
    push: true,
    sound: true,
  },
  display: {
    itemsPerPage: 25,
    defaultView: 'Table',
  },
};

type InitialPart = Omit<Part, 'history'>;

interface StatCardProps {
  title: string;
  value: string;
  trend?: string;
  trendDirection?: 'up' | 'down';
  icon: ReactNode;
  color: string;
}

const PartImage = ({ src, alt, className }: { src?: string, alt: string, className?: string }) => {
  const [error, setError] = useState(false);
  const placeholder = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='100' height='100' viewBox='0 0 24 24' fill='none' stroke='%23A89F94' stroke-width='1' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m7.5 4.27 9 5.15'/%3E%3Cpath d='M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z'/%3E%3Cpath d='m3.3 7 8.7 5 8.7-5'/%3E%3Cpath d='M12 22V12'/%3E%3C/svg%3E";
  
  return (
    <img 
      src={error || !src ? placeholder : src} 
      alt={alt}
      onError={() => setError(true)}
      className={className}
      referrerPolicy="no-referrer"
    />
  );
};

// --- Helper Functions ---

function searchParts(query: string, parts: Part[]) {
  if (!query) return parts;
  
  const lowQuery = query.toLowerCase();
  const searchTerms = lowQuery.split(/\s+/).filter(Boolean);
  
  return parts
    .map(part => {
      let score = 0;
      const pn = part.partNumber.toLowerCase();
      const desc = part.description.toLowerCase();
      const cat = part.category.toLowerCase();
      const wh = part.warehouse.toLowerCase();

      // Exact part number match (Highest priority)
      if (pn === lowQuery) score += 1000;
      else if (pn.includes(lowQuery)) score += 500;

      // Match each term
      searchTerms.forEach(term => {
        if (pn.includes(term)) score += 100;
        if (desc.includes(term)) score += 50;
        if (cat.includes(term)) score += 20;
        if (wh.includes(term)) score += 10;
        
        // Exact word match in description
        if (new RegExp(`\\b${term}\\b`).test(desc)) score += 30;
      });

      return { part, score };
    })
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .map(item => item.part);
}

// --- Constants ---

const PAYMENT_INFO = {
  payableTo: "PRINTEX ENGINEERS LTD",
  bank: "NCBA BANK KENYA PLC",
  branch: "LUNGA LUNGA",
  branchCode: "07128",
  bankCode: "07000",
  swiftCode: "CBAFKENX",
  accountNo: "3026970037",
  pinNo: "P051550104M",
  paybill: "880100",
  paybillAccount: "051501",
  tillNumber: "4977712"
};

// --- Mock Data ---

const INITIAL_PARTS_RAW: InitialPart[] = [
  // --- CATEGORY A: VALVES & CYLINDERS ---
  { id: '1', partNumber: 'M2.184.1111/05', description: '5/2 way solenoid control valve', warehouse: 'WH-North', status: 'In Stock', lastAction: '2 mins ago', quantity: 45, priceKsh: 14850, priceUsd: 30.00, category: 'Valves & Cylinders' },
  { id: '2', partNumber: 'M2.184.1121', description: '3/2 way normally closed valve', warehouse: 'WH-South', status: 'In Stock', lastAction: '14 mins ago', quantity: 12, priceKsh: 14850, priceUsd: 30.00, category: 'Valves & Cylinders' },
  { id: '3', partNumber: 'G2.184.0060', description: 'Pneumatic feeder stop', warehouse: 'WH-East', status: 'Low Stock', lastAction: '1 hour ago', quantity: 5, priceKsh: 15200, priceUsd: 34.00, category: 'Valves & Cylinders' },
  { id: '4', partNumber: '92.184.011', description: 'Festo valve unit', warehouse: 'WH-North', status: 'In Stock', lastAction: '3 hours ago', quantity: 8, priceKsh: 15000, priceUsd: 37.00, category: 'Valves & Cylinders' },
  { id: '5', partNumber: '61.184.1133', description: 'Vibrator control valve', warehouse: 'WH-West', status: 'In Stock', lastAction: '5 hours ago', quantity: 23, priceKsh: 15200, priceUsd: 35.00, category: 'Valves & Cylinders' },
  { id: '6', partNumber: 'M2.184.1071/04', description: 'Feeder stop mechanism', warehouse: 'WH-North', status: 'In Stock', lastAction: '2 mins ago', quantity: 45, priceKsh: 15200, priceUsd: 34.00, category: 'Valves & Cylinders' },
  { id: '7', partNumber: '61.184.1311/01', description: 'High-flow solenoid valve', warehouse: 'WH-South', status: 'Low Stock', lastAction: '14 mins ago', quantity: 3, priceKsh: 17250, priceUsd: 28.00, category: 'Valves & Cylinders' },
  { id: '8', partNumber: '98.184.1051', description: 'Solenoid valve with diagnostics', warehouse: 'WH-East', status: 'In Stock', lastAction: '1 hour ago', quantity: 15, priceKsh: 17250, priceUsd: 28.00, category: 'Valves & Cylinders' },
  { id: '9', partNumber: '00.580.4275/01', description: 'Double-acting cylinder 80mm', warehouse: 'WH-North', status: 'Out of Stock', lastAction: '3 hours ago', quantity: 0, priceKsh: 32250, priceUsd: 77.00, category: 'Valves & Cylinders' },
  { id: '10', partNumber: '87.334.010', description: 'Compact cylinder 50mm', warehouse: 'WH-West', status: 'In Stock', lastAction: '5 hours ago', quantity: 10, priceKsh: 0, priceUsd: 0, category: 'Valves & Cylinders' },
  { id: '11', partNumber: 'M2.184.1131/05', description: 'Proportional control valve', warehouse: 'WH-North', status: 'In Stock', lastAction: '2 mins ago', quantity: 4, priceKsh: 0, priceUsd: 0, category: 'Valves & Cylinders' },
  { id: '12', partNumber: '00.580.3909/02', description: 'Cylinder with guide', warehouse: 'WH-South', status: 'In Stock', lastAction: '14 mins ago', quantity: 12, priceKsh: 18250, priceUsd: 25.00, category: 'Valves & Cylinders' },
  { id: '13', partNumber: 'F4.334.044', description: 'Compact cylinder 40mm', warehouse: 'WH-East', status: 'Low Stock', lastAction: '1 hour ago', quantity: 2, priceKsh: 18250, priceUsd: 25.00, category: 'Valves & Cylinders' },
  { id: '14', partNumber: '87.334.007/01', description: 'Cylinder with feedback', warehouse: 'WH-North', status: 'In Stock', lastAction: '3 hours ago', quantity: 6, priceKsh: 18250, priceUsd: 25.00, category: 'Valves & Cylinders' },
  { id: '15', partNumber: 'L2.007.531', description: 'Heavy-duty piston', warehouse: 'WH-West', status: 'Low Stock', lastAction: '5 hours ago', quantity: 1, priceKsh: 65000, priceUsd: 210.00, category: 'Valves & Cylinders' },
  { id: '16', partNumber: '00.580.3387', description: 'Cylinder for CD102', warehouse: 'WH-North', status: 'In Stock', lastAction: '2 mins ago', quantity: 8, priceKsh: 15400, priceUsd: 26.00, category: 'Valves & Cylinders' },
  { id: '17', partNumber: '61.184.1191', description: 'Solenoid manifold 8-station', warehouse: 'WH-South', status: 'In Stock', lastAction: '14 mins ago', quantity: 5, priceKsh: 29500, priceUsd: 52.00, category: 'Valves & Cylinders' },

  // --- CATEGORY B: BELLOWS & SCREWS ---
  { id: '18', partNumber: 'BL-SM52', description: 'Bellows for SM52', warehouse: 'WH-East', status: 'In Stock', lastAction: '1 hour ago', quantity: 100, priceKsh: 3000, priceUsd: 4.20, category: 'Bellows & Screws' },
  { id: '19', partNumber: 'BL-SM74', description: 'Bellows for SM74', warehouse: 'WH-North', status: 'In Stock', lastAction: '3 hours ago', quantity: 80, priceKsh: 4250, priceUsd: 4.60, category: 'Bellows & Screws' },
  { id: '20', partNumber: 'BL-CD74', description: 'Bellows for CD74', warehouse: 'WH-West', status: 'In Stock', lastAction: '5 hours ago', quantity: 60, priceKsh: 4950, priceUsd: 4.60, category: 'Bellows & Screws' },
  { id: '21', partNumber: 'BL-CD102', description: 'Bellows for CD102', warehouse: 'WH-North', status: 'In Stock', lastAction: '2 mins ago', quantity: 40, priceKsh: 6050, priceUsd: 4.80, category: 'Bellows & Screws' },
  { id: '22', partNumber: 'BL-PM74', description: 'Bellows for PM74', warehouse: 'WH-South', status: 'Low Stock', lastAction: '14 mins ago', quantity: 5, priceKsh: 3795, priceUsd: 2.80, category: 'Bellows & Screws' },
  { id: '23', partNumber: 'AP-SM52', description: 'Autoplate system SM52', warehouse: 'WH-East', status: 'In Stock', lastAction: '1 hour ago', quantity: 2, priceKsh: 0, priceUsd: 0, category: 'Bellows & Screws' },
  { id: '24', partNumber: 'CPL-CLIPS', description: 'Autoplate clips set', warehouse: 'WH-North', status: 'In Stock', lastAction: '3 hours ago', quantity: 10, priceKsh: 0, priceUsd: 0, category: 'Bellows & Screws' },
  { id: '25', partNumber: 'SGL-CLIPS', description: 'Single autoplate clips', warehouse: 'WH-West', status: 'In Stock', lastAction: '5 hours ago', quantity: 20, priceKsh: 0, priceUsd: 0, category: 'Bellows & Screws' },
  { id: '26', partNumber: 'F4.614.5565', description: 'Friction wheels', warehouse: 'WH-North', status: 'In Stock', lastAction: '2 mins ago', quantity: 15, priceKsh: 6150, priceUsd: 22.00, category: 'Bellows & Screws' },
  { id: '27', partNumber: 'L2.030.421', description: 'Grub screws pack 100', warehouse: 'WH-South', status: 'In Stock', lastAction: '14 mins ago', quantity: 100, priceKsh: 1750, priceUsd: 1.20, category: 'Bellows & Screws' },
  { id: '28', partNumber: 'LCK-SCR', description: 'Locking screws pack 50', warehouse: 'WH-East', status: 'In Stock', lastAction: '1 hour ago', quantity: 50, priceKsh: 2950, priceUsd: 3.50, category: 'Bellows & Screws' },
  { id: '29', partNumber: 'DMP-CD74', description: 'Damper screws CD74', warehouse: 'WH-North', status: 'Low Stock', lastAction: '3 hours ago', quantity: 3, priceKsh: 9075, priceUsd: 11.00, category: 'Bellows & Screws' },
  { id: '30', partNumber: 'DMP-GEN', description: 'Damper screws universal', warehouse: 'WH-West', status: 'In Stock', lastAction: '5 hours ago', quantity: 12, priceKsh: 0, priceUsd: 0, category: 'Bellows & Screws' },
  { id: '31', partNumber: 'DMP-SM52', description: 'Damper screws SM52', warehouse: 'WH-North', status: 'In Stock', lastAction: '2 mins ago', quantity: 8, priceKsh: 0, priceUsd: 0, category: 'Bellows & Screws' },
  { id: '32', partNumber: 'TORS-SPR', description: 'Torsional springs', warehouse: 'WH-South', status: 'Low Stock', lastAction: '14 mins ago', quantity: 4, priceKsh: 4000, priceUsd: 4.80, category: 'Bellows & Screws' },
  { id: '33', partNumber: 'DS.196.2015', description: 'Technotrans controller', warehouse: 'WH-East', status: 'In Stock', lastAction: '1 hour ago', quantity: 1, priceKsh: 12750, priceUsd: 11.00, category: 'Bellows & Screws' },

  // --- CATEGORY C: GEARS & SUCKERS ---
  { id: '34', partNumber: 'M2.006.001', description: 'Worm gear', warehouse: 'WH-North', status: 'In Stock', lastAction: '3 hours ago', quantity: 5, priceKsh: 5500, priceUsd: 8.50, category: 'Gears & Suckers' },
  { id: '35', partNumber: '42.006.029', description: 'Worm gear assembly', warehouse: 'WH-West', status: 'In Stock', lastAction: '5 hours ago', quantity: 2, priceKsh: 5800, priceUsd: 8.50, category: 'Gears & Suckers' },
  { id: '37', partNumber: 'BLK-CUP', description: 'Block cups pack 50', warehouse: 'WH-North', status: 'In Stock', lastAction: '2 mins ago', quantity: 50, priceKsh: 100, priceUsd: 0.10, category: 'Gears & Suckers' },
  { id: '38', partNumber: '42.016.072', description: 'Feeder suckers pack 100', warehouse: 'WH-South', status: 'In Stock', lastAction: '14 mins ago', quantity: 100, priceKsh: 100, priceUsd: 0.10, category: 'Gears & Suckers' },
  { id: '39', partNumber: 'CUP-SUCK', description: 'Cup suckers pack 200', warehouse: 'WH-East', status: 'In Stock', lastAction: '1 hour ago', quantity: 200, priceKsh: 350, priceUsd: 0.10, category: 'Gears & Suckers' },
  { id: '40', partNumber: 'BRG-CD74', description: 'Bearing for CD74', warehouse: 'WH-North', status: 'Low Stock', lastAction: '3 hours ago', quantity: 3, priceKsh: 9310, priceUsd: 38.00, category: 'Gears & Suckers' },
  { id: '41', partNumber: 'GR-CD74', description: 'Drive gear for CD74', warehouse: 'WH-West', status: 'In Stock', lastAction: '5 hours ago', quantity: 4, priceKsh: 30450, priceUsd: 87.00, category: 'Gears & Suckers' },
  { id: '42', partNumber: 'RB-SUCK-08', description: 'Rubber sucker 0.8mm', warehouse: 'WH-North', status: 'In Stock', lastAction: '2 mins ago', quantity: 100, priceKsh: 100, priceUsd: 0.20, category: 'Gears & Suckers' },
  { id: '43', partNumber: 'RB-SUCK-10', description: 'Rubber sucker 1.0mm', warehouse: 'WH-South', status: 'In Stock', lastAction: '14 mins ago', quantity: 100, priceKsh: 100, priceUsd: 0.20, category: 'Gears & Suckers' },
  { id: '44', partNumber: 'DIA-CLIP', description: 'Diaphragm clips', warehouse: 'WH-East', status: 'In Stock', lastAction: '1 hour ago', quantity: 24, priceKsh: 13500, priceUsd: 20.00, category: 'Gears & Suckers' },

  // --- CATEGORY D: CAM FOLLOWERS ---
  { id: '45', partNumber: 'F-229817', description: 'Cam follower CD74/CD102', warehouse: 'WH-North', status: 'In Stock', lastAction: '3 hours ago', quantity: 12, priceKsh: 14750, priceUsd: 30.00, category: 'Cam Followers' },
  { id: '46', partNumber: '00.550.1471', description: 'Cam follower SM74', warehouse: 'WH-West', status: 'In Stock', lastAction: '5 hours ago', quantity: 10, priceKsh: 11250, priceUsd: 24.00, category: 'Cam Followers' },
  { id: '47', partNumber: '00.550.1505', description: 'Cam follower SM52', warehouse: 'WH-North', status: 'Low Stock', lastAction: '2 mins ago', quantity: 4, priceKsh: 6000, priceUsd: 6.00, category: 'Cam Followers' },
  { id: '48', partNumber: '00.550.0478', description: 'Cam follower SM74 heavy', warehouse: 'WH-South', status: 'In Stock', lastAction: '14 mins ago', quantity: 8, priceKsh: 11250, priceUsd: 24.00, category: 'Cam Followers' },

  // --- CATEGORY E: TAPES & NOZZLES ---
  { id: '49', partNumber: 'M2.015.848f', description: 'Suction tapes set of 4', warehouse: 'WH-East', status: 'In Stock', lastAction: '1 hour ago', quantity: 20, priceKsh: 4800, priceUsd: 6.00, category: 'Tapes & Nozzles' },
  { id: '50', partNumber: 'F2.028.267', description: 'Lifting nozzles pack 10', warehouse: 'WH-North', status: 'In Stock', lastAction: '3 hours ago', quantity: 30, priceKsh: 8880, priceUsd: 2.60, category: 'Tapes & Nozzles' },
  { id: '51', partNumber: 'G2.028.010/04', description: 'SM52 lifting nozzles', warehouse: 'WH-West', status: 'In Stock', lastAction: '5 hours ago', quantity: 25, priceKsh: 1750, priceUsd: 2.50, category: 'Tapes & Nozzles' },
  { id: '52', partNumber: 'VRT-PERF', description: 'Perforating blade', warehouse: 'WH-North', status: 'In Stock', lastAction: '2 mins ago', quantity: 5, priceKsh: 12800, priceUsd: 0, category: 'Tapes & Nozzles' },
  { id: '53', partNumber: 'BLK-HK', description: 'Blanket hooks pack 10', warehouse: 'WH-South', status: 'In Stock', lastAction: '14 mins ago', quantity: 50, priceKsh: 3150, priceUsd: 2.00, category: 'Tapes & Nozzles' },
  { id: '54', partNumber: 'BLK-HK-GTO', description: 'Blanket hooks GTO', warehouse: 'WH-East', status: 'In Stock', lastAction: '1 hour ago', quantity: 40, priceKsh: 3150, priceUsd: 2.00, category: 'Tapes & Nozzles' },
  { id: '55', partNumber: 'BLK-HK-SM', description: 'Blanket hooks SM', warehouse: 'WH-North', status: 'In Stock', lastAction: '3 hours ago', quantity: 35, priceKsh: 3150, priceUsd: 2.00, category: 'Tapes & Nozzles' },
  { id: '56', partNumber: 'BLK-HK-CD', description: 'Blanket hooks CD', warehouse: 'WH-West', status: 'In Stock', lastAction: '5 hours ago', quantity: 30, priceKsh: 3150, priceUsd: 2.00, category: 'Tapes & Nozzles' },
  ...Array.from({ length: 26 }, (_, i) => ({
    id: `${57 + i}`,
    partNumber: `CYL-HD-${['HD', 'CD74', 'CD102', 'SM74', 'SM102', 'SM52', 'PM74', 'GTO', 'XL105', 'SPD', 'DOM', 'RAP', 'RYO', 'KOM', 'MIT', 'SHIN', 'SAK', 'AKI', 'ROL', 'KBA', 'MAN', 'OMC', 'SOL', 'MIL', 'ATF', 'UNIVERSAL'][i]}`,
    description: `Cylinder head ${['universal fit', 'for CD74 press', 'for CD102 press', 'for SM74 press', 'for SM102 press', 'for SM52 press', 'for PM74 press', 'for GTO press', 'for XL105 press', 'for Speedmaster press', 'for Dominant press', 'for Rapida press', 'for Ryobi press', 'for Komori press', 'for Mitsubishi press', 'for Shinohara press', 'for Sakurai press', 'for Akiyama press', 'for Roland press', 'for KBA press', 'for Manroland press', 'for OMCSA press', 'for Solna press', 'for Miller press', 'for ATF press', 'universal variant'][i]}`,
    warehouse: 'WH-North',
    status: 'In Stock',
    lastAction: '1 day ago',
    quantity: 10,
    priceKsh: 10500,
    priceUsd: 12.00,
    category: 'Tapes & Nozzles'
  } as Part)),

  // --- CATEGORY F: ROLLERS & MOTORS ---
  { id: '83', partNumber: 'INK-ROL', description: 'Ink roller', warehouse: 'WH-North', status: 'In Stock', lastAction: '2 mins ago', quantity: 20, priceKsh: 7500, priceUsd: 15.00, category: 'Rollers & Motors' },
  { id: '84', partNumber: 'DMP-ROL', description: 'Dampening roller', warehouse: 'WH-South', status: 'In Stock', lastAction: '14 mins ago', quantity: 18, priceKsh: 8200, priceUsd: 16.00, category: 'Rollers & Motors' },
  { id: '85', partNumber: 'OSC-ROL', description: 'Oscillator roller', warehouse: 'WH-East', status: 'In Stock', lastAction: '1 hour ago', quantity: 15, priceKsh: 9500, priceUsd: 18.00, category: 'Rollers & Motors' },
  { id: '86', partNumber: 'VIB-ROL', description: 'Vibrator roller', warehouse: 'WH-North', status: 'In Stock', lastAction: '3 hours ago', quantity: 12, priceKsh: 8880, priceUsd: 17.00, category: 'Rollers & Motors' },
  { id: '87', partNumber: 'FRM-ROL', description: 'Form roller', warehouse: 'WH-West', status: 'Low Stock', lastAction: '5 hours ago', quantity: 4, priceKsh: 7200, priceUsd: 14.00, category: 'Rollers & Motors' },
  { id: '88', partNumber: 'PLT-GEAR', description: 'Plate cylinder gear', warehouse: 'WH-North', status: 'In Stock', lastAction: '2 mins ago', quantity: 8, priceKsh: 12500, priceUsd: 25.00, category: 'Rollers & Motors' },
  { id: '89', partNumber: 'BLK-GEAR', description: 'Blanket cylinder gear', warehouse: 'WH-South', status: 'In Stock', lastAction: '14 mins ago', quantity: 6, priceKsh: 13500, priceUsd: 27.00, category: 'Rollers & Motors' },
  { id: '90', partNumber: 'IMP-GEAR', description: 'Impression cylinder gear', warehouse: 'WH-East', status: 'In Stock', lastAction: '1 hour ago', quantity: 5, priceKsh: 14500, priceUsd: 29.00, category: 'Rollers & Motors' },
  { id: '91', partNumber: 'INK-PMP', description: 'Ink pump', warehouse: 'WH-North', status: 'Low Stock', lastAction: '3 hours ago', quantity: 2, priceKsh: 18500, priceUsd: 37.00, category: 'Rollers & Motors' },
  { id: '92', partNumber: 'DMP-PMP', description: 'Dampening pump', warehouse: 'WH-West', status: 'In Stock', lastAction: '5 hours ago', quantity: 4, priceKsh: 17500, priceUsd: 35.00, category: 'Rollers & Motors' },
  { id: '93', partNumber: 'INK-KNF', description: 'Ink knife', warehouse: 'WH-North', status: 'In Stock', lastAction: '2 mins ago', quantity: 30, priceKsh: 4500, priceUsd: 9.00, category: 'Rollers & Motors' },
  { id: '94', partNumber: 'DMP-KNF', description: 'Dampening knife', warehouse: 'WH-South', status: 'In Stock', lastAction: '14 mins ago', quantity: 25, priceKsh: 4200, priceUsd: 8.50, category: 'Rollers & Motors' },
  { id: '95', partNumber: 'INK-DCT', description: 'Ink duct roller', warehouse: 'WH-East', status: 'In Stock', lastAction: '1 hour ago', quantity: 10, priceKsh: 12500, priceUsd: 25.00, category: 'Rollers & Motors' },
  { id: '96', partNumber: 'DMP-DCT', description: 'Dampening duct roller', warehouse: 'WH-North', status: 'In Stock', lastAction: '3 hours ago', quantity: 12, priceKsh: 11500, priceUsd: 23.00, category: 'Rollers & Motors' },
  { id: '97', partNumber: 'INK-AGT', description: 'Ink agitator', warehouse: 'WH-West', status: 'In Stock', lastAction: '5 hours ago', quantity: 8, priceKsh: 15500, priceUsd: 31.00, category: 'Rollers & Motors' },
  { id: '98', partNumber: 'DMP-AGT', description: 'Dampening agitator', warehouse: 'WH-North', status: 'In Stock', lastAction: '2 mins ago', quantity: 10, priceKsh: 14500, priceUsd: 29.00, category: 'Rollers & Motors' },
  { id: '99', partNumber: 'INK-LVL', description: 'Ink level sensor', warehouse: 'WH-South', status: 'In Stock', lastAction: '14 mins ago', quantity: 20, priceKsh: 8500, priceUsd: 17.00, category: 'Rollers & Motors' },
  { id: '100', partNumber: 'DMP-LVL', description: 'Dampening level sensor', warehouse: 'WH-East', status: 'Low Stock', lastAction: '1 hour ago', quantity: 5, priceKsh: 8200, priceUsd: 16.00, category: 'Rollers & Motors' },
  { id: '101', partNumber: 'INK-FLT', description: 'Ink filter', warehouse: 'WH-North', status: 'In Stock', lastAction: '3 hours ago', quantity: 100, priceKsh: 2500, priceUsd: 5.00, category: 'Rollers & Motors' },
  { id: '102', partNumber: 'DMP-FLT', description: 'Dampening filter', warehouse: 'WH-West', status: 'In Stock', lastAction: '5 hours ago', quantity: 80, priceKsh: 2300, priceUsd: 4.50, category: 'Rollers & Motors' },
  { id: '103', partNumber: 'INK-HOS', description: 'Ink hose', warehouse: 'WH-North', status: 'In Stock', lastAction: '2 mins ago', quantity: 50, priceKsh: 3500, priceUsd: 7.00, category: 'Rollers & Motors' },
  { id: '104', partNumber: 'DMP-HOS', description: 'Dampening hose', warehouse: 'WH-South', status: 'In Stock', lastAction: '14 mins ago', quantity: 45, priceKsh: 3200, priceUsd: 6.50, category: 'Rollers & Motors' },
  { id: '105', partNumber: 'INK-NOZ', description: 'Ink nozzle', warehouse: 'WH-East', status: 'In Stock', lastAction: '1 hour ago', quantity: 60, priceKsh: 1500, priceUsd: 3.00, category: 'Rollers & Motors' },
  { id: '106', partNumber: 'DMP-NOZ', description: 'Dampening nozzle', warehouse: 'WH-North', status: 'In Stock', lastAction: '3 hours ago', quantity: 55, priceKsh: 1400, priceUsd: 2.80, category: 'Rollers & Motors' },
  { id: '107', partNumber: 'INK-VLV', description: 'Ink valve', warehouse: 'WH-West', status: 'In Stock', lastAction: '5 hours ago', quantity: 15, priceKsh: 5500, priceUsd: 11.00, category: 'Rollers & Motors' },
  { id: '108', partNumber: 'DMP-VLV', description: 'Dampening valve', warehouse: 'WH-North', status: 'In Stock', lastAction: '2 mins ago', quantity: 12, priceKsh: 5200, priceUsd: 10.50, category: 'Rollers & Motors' },
  { id: '109', partNumber: 'INK-HTR', description: 'Ink heater', warehouse: 'WH-South', status: 'Low Stock', lastAction: '14 mins ago', quantity: 3, priceKsh: 18500, priceUsd: 37.00, category: 'Rollers & Motors' },
  { id: '110', partNumber: 'DMP-HTR', description: 'Dampening heater', warehouse: 'WH-East', status: 'In Stock', lastAction: '1 hour ago', quantity: 5, priceKsh: 17500, priceUsd: 35.00, category: 'Rollers & Motors' },
  { id: '111', partNumber: 'INK-CLR', description: 'Ink cooler', warehouse: 'WH-North', status: 'Out of Stock', lastAction: '3 hours ago', quantity: 0, priceKsh: 19500, priceUsd: 39.00, category: 'Rollers & Motors' },
  { id: '112', partNumber: 'DMP-CLR', description: 'Dampening cooler', warehouse: 'WH-West', status: 'In Stock', lastAction: '5 hours ago', quantity: 2, priceKsh: 18500, priceUsd: 37.00, category: 'Rollers & Motors' },
  { id: '113', partNumber: 'INK-SNS', description: 'Ink sensor', warehouse: 'WH-North', status: 'In Stock', lastAction: '2 mins ago', quantity: 10, priceKsh: 9500, priceUsd: 19.00, category: 'Rollers & Motors' },
  { id: '114', partNumber: 'DMP-SNS', description: 'Dampening sensor', warehouse: 'WH-South', status: 'In Stock', lastAction: '14 mins ago', quantity: 8, priceKsh: 9200, priceUsd: 18.50, category: 'Rollers & Motors' },
  { id: '115', partNumber: 'INK-MTR', description: 'Ink motor', warehouse: 'WH-East', status: 'Low Stock', lastAction: '1 hour ago', quantity: 2, priceKsh: 22500, priceUsd: 45.00, category: 'Rollers & Motors' },
  { id: '116', partNumber: 'DMP-MTR', description: 'Dampening motor', warehouse: 'WH-North', status: 'In Stock', lastAction: '3 hours ago', quantity: 4, priceKsh: 21500, priceUsd: 43.00, category: 'Rollers & Motors' },
];

const INITIAL_PARTS: Part[] = INITIAL_PARTS_RAW.map(p => ({
  ...p,
  image: `/images/parts/${p.partNumber}.jpg`,
  history: [
    {
      id: `h-${p.id}-0`,
      date: new Date(Date.now() - 1000 * 60 * 60 * 24 * 7).toISOString(),
      action: 'Creation',
      quantity: p.quantity,
      user: 'System Admin',
      note: 'Initial import to catalog'
    }
  ]
}));

export default function App() {
  const [isConnected, setIsConnected] = useState(true);

  useEffect(() => {
    socket.on('connect', () => setIsConnected(true));
    socket.on('disconnect', () => setIsConnected(false));
    return () => {
      socket.off('connect');
      socket.off('disconnect');
    };
  }, []);

  const [activeTab, setActiveTab] = useState('Dashboard');
  const [isAiOpen, setIsAiOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All Categories');
  const [customRefNo, setCustomRefNo] = useState('');
  const [isPrintingMode, setIsPrintingMode] = useState(false);
  const [parts, setParts] = useState<Part[]>(INITIAL_PARTS);
  const [showPaymentInfo, setShowPaymentInfo] = useState(false);
  const [selectedPartForHistory, setSelectedPartForHistory] = useState<Part | null>(null);
  const [user, setUser] = useState<{ displayName: string, email: string } | null>(null);
  const [localName, setLocalName] = useState('');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [selectedPartIds, setSelectedPartIds] = useState<string[]>([]);
  const [aiRankedParts, setAiRankedParts] = useState<Part[] | null>(null);
  const [settings, setSettings] = useState<UserSettings>(() => {
    const saved = localStorage.getItem('printex_settings');
    return saved ? JSON.parse(saved) : DEFAULT_SETTINGS;
  });
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    const saved = localStorage.getItem('printex_recent_searches');
    return saved ? JSON.parse(saved) : [];
  });
  const [generatedInvoices, setGeneratedInvoices] = useState<{ id: string, date: string, type: string, partsCount: number, totalKsh: number, parts: Part[], customer?: string }[]>(() => {
    const saved = localStorage.getItem('printex_invoices');
    return saved ? JSON.parse(saved) : [];
  });
  const [invoiceDrafts, setInvoiceDrafts] = useState<{ id: string, date: string, parts: Part[], totalKsh: number }[]>(() => {
    const saved = localStorage.getItem('printex_drafts');
    return saved ? JSON.parse(saved) : [];
  });

  const [invoiceUploadModal, setInvoiceUploadModal] = useState<{
    isOpen: boolean,
    file: File | null,
    isParsing: boolean,
    extractedData: { type: 'PURCHASE' | 'SALES', items: any[], rawText: string, aiEnhanced?: boolean } | null,
    error: string | null
  }>({
    isOpen: false,
    file: null,
    isParsing: false,
    extractedData: null,
    error: null
  });

  const [lastSync, setLastSync] = useState<string>(new Date().toLocaleTimeString());

  useEffect(() => {
    const localUser = localStorage.getItem('printex_local_user');
    if (localUser) setUser(JSON.parse(localUser));

    socket.on('sync_full', (data) => {
      // Parts migration
      if (data.parts && data.parts.length > 0) {
        setParts(data.parts);
      } else {
        socket.emit('update_data', { key: 'parts', data: parts });
      }

      // Settings migration
      if (data.settings) {
        setSettings(data.settings);
      } else {
        socket.emit('update_data', { key: 'settings', data: settings });
      }

      // Invoices migration
      if (data.invoices && data.invoices.length > 0) {
        setGeneratedInvoices(data.invoices);
      } else if (generatedInvoices.length > 0) {
        socket.emit('update_data', { key: 'invoices', data: generatedInvoices });
      }

      // Drafts migration
      if (data.drafts && data.drafts.length > 0) {
        setInvoiceDrafts(data.drafts);
      } else if (invoiceDrafts.length > 0) {
        socket.emit('update_data', { key: 'drafts', data: invoiceDrafts });
      }

      // Searches migration
      if (data.recentSearches && data.recentSearches.length > 0) {
        setRecentSearches(data.recentSearches);
      } else if (recentSearches.length > 0) {
        socket.emit('update_data', { key: 'recentSearches', data: recentSearches });
      }

      setLastSync(new Date().toLocaleTimeString());
    });

    socket.on('sync_update', (update) => {
      if (update.key === 'parts') { setParts(update.data); localStorage.setItem('printex_parts', JSON.stringify(update.data)); }
      if (update.key === 'settings') { setSettings(update.data); localStorage.setItem('printex_settings', JSON.stringify(update.data)); }
      if (update.key === 'invoices') { setGeneratedInvoices(update.data); localStorage.setItem('printex_invoices', JSON.stringify(update.data)); }
      if (update.key === 'drafts') { setInvoiceDrafts(update.data); localStorage.setItem('printex_drafts', JSON.stringify(update.data)); }
      if (update.key === 'recentSearches') { setRecentSearches(update.data); localStorage.setItem('printex_recent_searches', JSON.stringify(update.data)); }
      setLastSync(new Date().toLocaleTimeString());
    });

    return () => {
      socket.off('sync_full');
      socket.off('sync_update');
    };
  }, []);

  // Sync wrappers to emit changes
  const syncParts = (newParts: Part[]) => {
    setParts(newParts);
    localStorage.setItem('printex_parts', JSON.stringify(newParts));
    socket.emit('update_data', { key: 'parts', data: newParts });
  };
  const syncSettings = (newSettings: UserSettings) => {
    setSettings(newSettings);
    localStorage.setItem('printex_settings', JSON.stringify(newSettings));
    socket.emit('update_data', { key: 'settings', data: newSettings });
  };
  const syncInvoices = (newInvoices: any[]) => {
    setGeneratedInvoices(newInvoices);
    localStorage.setItem('printex_invoices', JSON.stringify(newInvoices));
    socket.emit('update_data', { key: 'invoices', data: newInvoices });
  };
  const syncDrafts = (newDrafts: any[]) => {
    setInvoiceDrafts(newDrafts);
    localStorage.setItem('printex_drafts', JSON.stringify(newDrafts));
    socket.emit('update_data', { key: 'drafts', data: newDrafts });
  };
  const syncSearches = (newSearches: string[]) => {
    setRecentSearches(newSearches);
    localStorage.setItem('printex_recent_searches', JSON.stringify(newSearches));
    socket.emit('update_data', { key: 'recentSearches', data: newSearches });
  };

  useEffect(() => {
    if (settings.theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [settings.theme]);

  const handleLocalLogin = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!localName.trim()) return;
    const lu = { displayName: localName, email: `${localName.replace(/\s+/g,'').toLowerCase()}@local.network` };
    setUser(lu);
    localStorage.setItem('printex_local_user', JSON.stringify(lu));
  };

  const handleGoogleLogin = async () => {
    try {
      const result = await signInWithPopup(auth, googleProvider);
      if (result.user) {
        const gu = { displayName: result.user.displayName || 'Google User', email: result.user.email || '' };
        setUser(gu);
        localStorage.setItem('printex_local_user', JSON.stringify(gu));
      }
    } catch (error: any) {
      console.error("Authentication error:", error);
      if (error?.code === 'auth/popup-closed-by-user') {
        alert("The login popup was closed before finishing. If your browser is blocking popups, please click the 'Open in New Tab' icon at the top right of this preview, or try temporarily turning off your popup blocker.");
      } else {
        alert("Failed to sign in with Google. Check console for details: " + error.message);
      }
    }
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
    } catch(e) {}
    setUser(null);
    localStorage.removeItem('printex_local_user');
  };

  const handleInvoiceUpload = async (file: File) => {
    setInvoiceUploadModal(prev => ({ ...prev, isOpen: true, isParsing: true, error: null, file }));
    const formData = new FormData();
    formData.append('invoice', file);

    try {
      // Step 1: Local parsing for base context
      const res = await fetch('/api/parse-invoice', {
        method: 'POST',
        body: formData
      });
      let data = await res.json();
      if (data.error) throw new Error(data.error);

      let aiItems = data.items;
      let aiType = data.type;
      let aiEnhanced = false;

      // Step 2: Gemini Enhancement (if key is present)
      if (isAiReady) {
        try {
          const enhanced = await enhanceInvoiceParsing(data.rawText);
          if (enhanced && enhanced.items.length > 0) {
            aiItems = enhanced.items.map((item: any) => ({
              ...item,
              rawName: item.description // Map Gemini's description back to rawName for consistency
            }));
            aiType = enhanced.type;
            aiEnhanced = true;
          }
        } catch (aiErr) {
          console.warn("AI enhancement failed, falling back to local extraction", aiErr);
        }
      }

      // Smart matching logic
      const matchedItems = aiItems.map((item: any) => {
        // Match by exact part number first
        let matchedPart = parts.find(p => p.partNumber.toLowerCase() === item.partNumber?.toLowerCase());
        
        // If no PN match, try partial description match
        if (!matchedPart) {
          const query = (item.rawName || item.description || "").toLowerCase();
          matchedPart = parts.find(p => p.description.toLowerCase().includes(query) || query.includes(p.description.toLowerCase()));
        }

        return {
          ...item,
          match: matchedPart,
          confirmed: true,
          editedName: matchedPart ? matchedPart.description : (item.description || item.rawName),
          editedPartNumber: matchedPart ? matchedPart.partNumber : (item.partNumber || ""),
          editedQuantity: item.quantity,
          category: item.category || (matchedPart ? matchedPart.category : 'Uncategorized'),
          warehouse: item.warehouse || (matchedPart ? matchedPart.warehouse : 'WH-North')
        };
      });

      setInvoiceUploadModal(prev => ({ 
        ...prev, 
        isParsing: false, 
        extractedData: { 
          ...data, 
          type: aiType,
          items: matchedItems, 
          aiEnhanced 
        } 
      }));
    } catch (err: any) {
      setInvoiceUploadModal(prev => ({ ...prev, isParsing: false, error: err.message }));
    }
  };

  const handleConfirmInvoiceImport = () => {
    if (!invoiceUploadModal.extractedData) return;
    
    let updatedParts = [...parts];
    const type = invoiceUploadModal.extractedData.type;

    invoiceUploadModal.extractedData.items.forEach(item => {
      if (!item.confirmed) return;
      
      const delta = type === 'PURCHASE' ? item.editedQuantity : -item.editedQuantity;
      
      if (item.match) {
        updatedParts = updatedParts.map(p => {
          if (p.id === item.match.id) {
            const newQty = Math.max(0, p.quantity + delta);
            return {
              ...p,
              quantity: newQty,
              status: newQty > 10 ? 'In Stock' : (newQty > 0 ? 'Low Stock' : 'Out of Stock') as any,
              lastAction: 'Updated via Invoice',
              category: item.category || p.category,
              warehouse: item.warehouse || p.warehouse,
              history: [...p.history, {
                id: `h-inv-${Date.now()}-${Math.random()}`,
                date: new Date().toISOString(),
                action: type === 'PURCHASE' ? 'Restock' : 'Dispatch',
                quantity: item.editedQuantity,
                user: user?.displayName || 'System Agent',
                note: `Auto-updated from invoice ${type === 'PURCHASE' ? 'Purchase' : 'Sales'} import`
              }]
            };
          }
          return p;
        });
      } else {
        // Create new item
        const newPart: Part = {
          id: Math.random().toString(36).substring(2, 11),
          partNumber: item.editedPartNumber,
          description: item.editedName,
          category: item.category || 'Uncategorized',
          warehouse: item.warehouse || 'WH-North',
          status: delta > 10 ? 'In Stock' : (delta > 0 ? 'Low Stock' : 'Out of Stock'),
          quantity: Math.max(0, delta),
          priceKsh: 0,
          priceUsd: 0,
          lastAction: 'Created via Invoice',
          history: [{
            id: `h-inv-${Date.now()}`,
            date: new Date().toISOString(),
            action: 'Creation',
            quantity: Math.max(0, delta),
            user: user?.displayName || 'System Agent',
            note: 'Automatically created from invoice import'
          }]
        };
        updatedParts.push(newPart);
      }
    });

    syncParts(updatedParts);
    setInvoiceUploadModal({ isOpen: false, file: null, isParsing: false, extractedData: null, error: null });
  };

  const updateInvoiceMatchField = (index: number, field: string, value: any) => {
    setInvoiceUploadModal(prev => {
      if (!prev.extractedData) return prev;
      const newItems = [...prev.extractedData.items];
      newItems[index] = { ...newItems[index], [field]: value };
      return { ...prev, extractedData: { ...prev.extractedData, items: newItems } };
    });
  };

  const toggleInvoiceItemConfirmation = (index: number) => {
    setInvoiceUploadModal(prev => {
      if (!prev.extractedData) return prev;
      const newItems = [...prev.extractedData.items];
      newItems[index] = { ...newItems[index], confirmed: !newItems[index].confirmed };
      return { ...prev, extractedData: { ...prev.extractedData, items: newItems } };
    });
  };

  const generatePartPDF = (part: Part) => {
    const doc = new jsPDF();
    
    // Header
    doc.setFontSize(22);
    doc.setTextColor(74, 68, 63); // natural-ink
    doc.text("PRINTEX ENGINEERS LTD", 105, 20, { align: 'center' });
    
    doc.setFontSize(10);
    doc.text("Industrial Solutions & Parts Catalog", 105, 28, { align: 'center' });
    
    // Divider
    doc.setDrawColor(217, 209, 199); // natural-line
    doc.line(20, 35, 190, 35);
    
    // Quote Info
    doc.setFontSize(14);
    doc.text("PART QUOTATION", 20, 50);
    doc.setFontSize(10);
    doc.text(`Date: ${new Date().toLocaleDateString()}`, 190, 50, { align: 'right' });
    
    // Part Table
    autoTable(doc, {
      startY: 60,
      head: [['Part Number', 'Description', 'Category', 'Price (Ksh)', 'Price (USD)']],
      body: [[
        part.partNumber,
        part.description,
        part.category,
        part.priceKsh > 0 ? `Ksh ${part.priceKsh.toLocaleString()}` : 'Contact Sales',
        part.priceUsd > 0 ? `$${part.priceUsd.toFixed(2)}` : 'Contact Sales'
      ]],
      theme: 'grid',
      headStyles: { fillColor: [139, 157, 131] }, // natural-sage
      styles: { font: 'helvetica', fontSize: 9 }
    });
    
    // Payment Instructions
    const finalY = (doc as any).lastAutoTable.finalY + 20;
    doc.setFontSize(12);
    doc.text("PAYMENT INFORMATION", 20, finalY);
    
    doc.setFontSize(9);
    let currentY = finalY + 10;
    doc.text(`Payable To: ${PAYMENT_INFO.payableTo}`, 20, currentY); currentY += 5;
    doc.text(`Bank: ${PAYMENT_INFO.bank}`, 20, currentY); currentY += 5;
    doc.text(`Branch: ${PAYMENT_INFO.branch} (Code: ${PAYMENT_INFO.branchCode})`, 20, currentY); currentY += 5;
    doc.text(`Account No: ${PAYMENT_INFO.accountNo}`, 20, currentY); currentY += 5;
    doc.text(`Swift/Bank Code: ${PAYMENT_INFO.swiftCode} / ${PAYMENT_INFO.bankCode}`, 20, currentY); currentY += 10;
    
    doc.text(`M-Pesa Paybill: ${PAYMENT_INFO.paybill}`, 20, currentY); currentY += 5;
    doc.text(`M-Pesa Account: ${PAYMENT_INFO.paybillAccount}`, 20, currentY); currentY += 5;
    doc.text(`Till Number: ${PAYMENT_INFO.tillNumber}`, 20, currentY);
    
    // Footer
    doc.setFontSize(8);
    doc.setTextColor(168, 159, 148);
    doc.text("This is a computer-generated quote. Prices subject to change based on exchange rates.", 105, 285, { align: 'center' });
    
    doc.save(`${part.partNumber}_quote.pdf`);
  };

  const generateBulkPDF = (selectedParts: Part[], type: 'Dispatch Note' | 'Invoice' | 'Proforma Invoice', customerDetails?: { name: string, refNo?: string }, shouldPrint: boolean = false) => {
    const doc = new jsPDF();
    
    // Header
    doc.setFontSize(22);
    doc.setTextColor(74, 68, 63); 
    doc.text("PRINTEX ENGINEERS LTD", 105, 20, { align: 'center' });
    
    doc.setFontSize(10);
    doc.text("Industrial Solutions & Parts Catalog", 105, 28, { align: 'center' });
    
    doc.setDrawColor(217, 209, 199); 
    doc.line(20, 35, 190, 35);
    
    // Document Info
    doc.setFontSize(14);
    doc.text(type.toUpperCase(), 20, 50);
    doc.setFontSize(10);
    
    if (customerDetails?.name) {
      doc.text(`Bill To: ${customerDetails.name}`, 20, 58);
    }

    doc.text(`Date: ${new Date().toLocaleDateString()}`, 190, 50, { align: 'right' });
    const ref = customerDetails?.refNo || `PR-${type === 'Invoice' ? 'INV' : type === 'Proforma Invoice' ? 'PRO' : 'DN'}-${Math.floor(Math.random() * 10000)}`;
    doc.text(`Ref: ${ref}`, 190, 55, { align: 'right' });
    
    // Table Data
    const tableBody = selectedParts.map(p => [
      p.partNumber,
      p.description,
      p.quantity.toString(),
      p.priceKsh > 0 ? p.priceKsh.toLocaleString() : '-',
      p.priceUsd > 0 ? `$${p.priceUsd.toFixed(2)}` : '-'
    ]);

    autoTable(doc, {
      startY: 65,
      head: [['Part #', 'Description', 'Qty', 'Unit Price (Ksh)', 'Unit Price (USD)']],
      body: tableBody,
      theme: 'grid',
      headStyles: { fillColor: [139, 157, 131] }, 
      styles: { font: 'helvetica', fontSize: 8 }
    });
    
    const finalY = (doc as any).lastAutoTable.finalY + 15;
    
    // Totals
    const totalKsh = selectedParts.reduce((acc, p) => acc + (p.priceKsh * p.quantity), 0);
    const totalUsd = selectedParts.reduce((acc, p) => acc + (p.priceUsd * p.quantity), 0);

    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.text(`Total amount (Ksh): ${totalKsh.toLocaleString()}`, 190, finalY, { align: 'right' });
    doc.text(`Total amount (USD): $${totalUsd.toFixed(2)}`, 190, finalY + 7, { align: 'right' });

    if (type === 'Invoice' || type === 'Proforma Invoice') {
      let currentY = finalY + 20;
      doc.setFontSize(10);
      doc.setFont('helvetica', 'bold');
      doc.text("DETAILED PAYMENT INFORMATION:", 20, currentY);
      currentY += 8;
      doc.setFontSize(8);
      doc.setFont('helvetica', 'normal');
      doc.text(`Bank: ${PAYMENT_INFO.bank} | Account Name: ${PAYMENT_INFO.payableTo}`, 20, currentY); currentY += 5;
      doc.text(`Account No: ${PAYMENT_INFO.accountNo} | Branch Code: ${PAYMENT_INFO.branchCode}`, 20, currentY); currentY += 5;
      doc.text(`MPESA Paybill: ${PAYMENT_INFO.paybill} | Account: ${PAYMENT_INFO.paybillAccount} | Till: ${PAYMENT_INFO.tillNumber}`, 20, currentY);
      
      // Save to history
      setGeneratedInvoices(prev => [{
        id: (type === 'Invoice' ? 'INV-' : 'PRO-') + Math.floor(Math.random() * 100000),
        date: new Date().toISOString(),
        type: type,
        partsCount: selectedParts.length,
        totalKsh: totalKsh,
        customer: customerDetails?.name,
        parts: selectedParts
      }, ...prev]);
    } else {
      // Payment Info (compact)
      doc.setFontSize(8);
      doc.setFont('helvetica', 'normal');
      doc.text("PAYMENT INSTRUCTIONS:", 20, finalY + 20);
      doc.text(`Paybill: ${PAYMENT_INFO.paybill} / Acc: ${PAYMENT_INFO.paybillAccount} | Till: ${PAYMENT_INFO.tillNumber}`, 20, finalY + 25);
      doc.text(`Bank: ${PAYMENT_INFO.bank} | Acc No: ${PAYMENT_INFO.accountNo}`, 20, finalY + 30);

      // Save to history
      setGeneratedInvoices(prev => [{
        id: `DN-${Math.floor(Math.random() * 100000)}`,
        date: new Date().toISOString(),
        type: 'Dispatch Note',
        partsCount: selectedParts.length,
        totalKsh: totalKsh,
        customer: customerDetails?.name,
        parts: selectedParts
      }, ...prev]);
    }
    
    if (shouldPrint) {
      doc.autoPrint();
      const string = doc.output('bloburl');
      const x = window.open(string, '_blank');
      if (x) x.focus();
    } else {
      doc.save(`Printex_${type.replace(' ', '_')}_${Date.now()}.pdf`);
    }
  };

  const togglePartSelection = (id: string) => {
    setSelectedPartIds(prev => 
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = (filteredParts: Part[]) => {
    const filteredIds = filteredParts.map(p => p.id);
    const allSelected = filteredIds.every(id => selectedPartIds.includes(id));
    
    if (allSelected) {
      setSelectedPartIds(prev => prev.filter(id => !filteredIds.includes(id)));
    } else {
      setSelectedPartIds(prev => [...new Set([...prev, ...filteredIds])]);
    }
  };

  const lowStockCount = useMemo(() => parts.filter(p => p.status === 'Low Stock' || p.status === 'Out of Stock').length, [parts]);
  const outOfStockCount = useMemo(() => parts.filter(p => p.status === 'Out of Stock').length, [parts]);
  const [addPartNumber, setAddPartNumber] = useState('');
  const [addPartDescriptor, setAddPartDescriptor] = useState('');
  const [addPartImage, setAddPartImage] = useState('');
  const [isEnhancingDesc, setIsEnhancingDesc] = useState(false);
  const [isSuggestingPartNum, setIsSuggestingPartNum] = useState(false);
  
  // Image Resolution Logic
  const getPartImage = (part: Part) => {
    return part.image || `/images/parts/${part.partNumber}.jpg`;
  };
  const [showPortfolio, setShowPortfolio] = useState(true);
  const [invoiceModal, setInvoiceModal] = useState<{isOpen: boolean, type: 'Dispatch Note' | 'Invoice' | 'Proforma Invoice', partsToProcess?: Part[]} | null>(null);
  const [invoiceCompany, setInvoiceCompany] = useState('');

  const PREDEFINED_CATEGORIES = [
    'Bellows & Screws',
    'Cam Followers',
    'Gears & Suckers',
    'Rollers & Motors',
    'Tapes & Nozzles',
    'Valves & Cylinders'
  ];

  const sortedCategories = useMemo(() => {
    return Array.from(new Set([...PREDEFINED_CATEGORIES, ...parts.map(p => p.category)])).sort((a, b) => a.localeCompare(b));
  }, [parts]);

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>, setter: React.Dispatch<React.SetStateAction<string>>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_WIDTH = 800;
        const MAX_HEIGHT = 800;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > MAX_WIDTH) { height *= MAX_WIDTH / width; width = MAX_WIDTH; }
        } else {
          if (height > MAX_HEIGHT) { width *= MAX_HEIGHT / height; height = MAX_HEIGHT; }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, width, height);
        setter(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  const handleEnhanceDescription = async () => {
    if (!addPartNumber && !addPartDescriptor) return;
    setIsEnhancingDesc(true);
    try {
      if (isAiReady) {
        const result = await aiEnhanceDesc(addPartDescriptor || addPartNumber, addPartNumber);
        if (result) {
          setAddPartDescriptor(result.description);
          if (!addPartNumber) setAddPartNumber(result.partNumber);
          return;
        }
      }
      
      // Static Fallback
      setAddPartDescriptor(`${addPartDescriptor || addPartNumber} - Industrial precision component for printing systems.`);
    } catch (e) {
      console.error("Enhancement failed:", e);
    } finally {
      setIsEnhancingDesc(false);
    }
  };

  const handleSuggestPartNumber = async () => {
    if (!addPartDescriptor) return;
    setIsSuggestingPartNum(true);
    try {
      if (isAiReady) {
        const pn = await aiSuggestPN(addPartDescriptor);
        if (pn) {
          setAddPartNumber(pn.toUpperCase());
          return;
        }
      }
      
      // Static Fallback
      const prefix = addPartDescriptor.split(' ')[0].substring(0, 3).toUpperCase();
      setAddPartNumber(`${prefix}-${Math.floor(Math.random() * 1000 + 1000)}`);
    } catch (e) {
      console.error("Suggestion failed:", e);
    } finally {
      setIsSuggestingPartNum(false);
    }
  };

  const totalValueUsd = useMemo(() => parts.reduce((acc, p) => acc + (p.priceUsd * p.quantity), 0), [parts]);
  const totalValueKsh = useMemo(() => parts.reduce((acc, p) => acc + (p.priceKsh * p.quantity), 0), [parts]);

  const filteredParts = useMemo(() => {
    const matched = searchParts(searchQuery, parts);
    return categoryFilter === 'All Categories' 
      ? matched 
      : matched.filter(p => p.category === categoryFilter);
  }, [parts, searchQuery, categoryFilter]);

  useEffect(() => {
    if (searchQuery && isAiReady && filteredParts.length > 0) {
      const timer = setTimeout(() => {
        aiSearchEnhance(searchQuery, filteredParts).then(ranked => {
          if (ranked) setAiRankedParts(ranked);
        });
      }, 800); // Debounce AI search
      return () => clearTimeout(timer);
    } else {
      setAiRankedParts(null);
    }
  }, [searchQuery, filteredParts]);

  const displayParts = aiRankedParts || filteredParts;

  // --- Components ---

  const handleUpdatePartQuantity = (partNumber: string, delta: number, action: 'Dispatch' | 'Restock', note?: string) => {
    const updatedParts = parts.map(p => {
      if (p.partNumber === partNumber) {
        const newQty = p.quantity + delta;
        return {
          ...p,
          quantity: newQty >= 0 ? newQty : 0,
          status: newQty > 10 ? 'In Stock' : (newQty > 0 ? 'Low Stock' : 'Out of Stock'),
          history: [...p.history, {
            id: `h-ai-${Date.now()}`,
            date: new Date().toISOString(),
            action: action,
            quantity: Math.abs(delta),
            user: 'Printex',
            note: note || `Stock updated via AI Terminal`
          }]
        };
      }
      return p;
    });
    syncParts(updatedParts);
  };

  const handleRegisterPartFromAI = (partData: Partial<Part>) => {
    const newPart: Part = {
      id: Math.random().toString(36).substring(2, 11),
      partNumber: partData.partNumber || `PN-${Date.now()}`,
      description: partData.description || 'Auto-generated via AI',
      category: partData.category || 'Unknown',
      warehouse: partData.warehouse || 'WH-North',
      quantity: partData.quantity || 0,
      priceKsh: partData.priceKsh || 0,
      priceUsd: partData.priceUsd || 0,
      status: (partData.quantity || 0) > 10 ? 'In Stock' : ((partData.quantity || 0) > 0 ? 'Low Stock' : 'Out of Stock'),
      lastAction: 'Registered by AI',
      history: [{
        id: `h-ai-create-${Date.now()}`,
        date: new Date().toISOString(),
        action: 'Creation',
        quantity: partData.quantity || 0,
        user: 'Printex',
        note: 'New part registered via document analysis & reasoning'
      }]
    };
    syncParts([newPart, ...parts]);
    return newPart;
  };

  const handleCreateOrder = (partNumber: string, quantity: number, customerName: string) => {
    const part = parts.find(p => p.partNumber === partNumber);
    if (!part) return { status: 'error', message: 'Part not found' };
    if (part.quantity < quantity) return { status: 'error', message: 'Insufficient stock' };

    // 1. Update Inventory
    handleUpdatePartQuantity(partNumber, -quantity, 'Dispatch', `Ordered by ${customerName}`);

    // 2. Create Proforma Invoice
    const newInvoice = {
      id: `INV-${Date.now()}`,
      date: new Date().toISOString(),
      type: 'Proforma',
      partsCount: 1,
      totalKsh: part.priceKsh * quantity,
      customer: customerName,
      parts: [{ ...part, quantity }]
    };

    syncInvoices([newInvoice, ...generatedInvoices]);

    return { 
      status: 'success', 
      invoiceId: newInvoice.id, 
      message: `Order for ${quantity}x ${part.partNumber} created for ${customerName}. Proforma Invoice ${newInvoice.id} generated and stock adjusted.` 
    };
  };

  const SidebarItem = ({ icon: Icon, label, active, onClick }: { icon: any, label: string, active: boolean, onClick: () => void }) => (
    <button 
      onClick={onClick}
      className={`w-full flex items-center px-4 py-3 mx-2 rounded-xl transition-all duration-200 group ${
        active ? 'text-natural-primary font-bold' : 'text-natural-stone hover:text-natural-primary'
      }`}
    >
      <Icon className={`mr-3 w-5 h-5 ${active ? 'text-natural-sage' : 'text-natural-stone opacity-60 group-hover:opacity-100'}`} />
      <span className="font-sans text-xs uppercase tracking-widest">{label}</span>
    </button>
  );

  const StatCard = ({ title, value, trend, trendDirection, icon, color }: StatCardProps) => (
    <motion.div 
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className={`bg-white border border-natural-line rounded-[32px] p-6 shadow-sm flex flex-col justify-between h-48`}
    >
      <div className="flex justify-between items-start mb-3">
        <span className="text-[10px] font-bold text-natural-stone uppercase tracking-widest">{title}</span>
        <div className="text-natural-sage">{icon}</div>
      </div>
      <div className="text-4xl font-serif italic text-natural-primary">{value}</div>
      {trend && (
        <div className={`flex items-center mt-2 text-[11px] font-semibold ${trendDirection === 'up' ? 'text-natural-sage' : 'text-natural-clay'}`}>
          {trendDirection === 'up' ? <TrendingUp className="w-3 h-3 mr-1" /> : <ArrowDownRight className="w-3 h-3 mr-1" />}
          {trend}
        </div>
      )}
    </motion.div>
  );

  if (!user) {
    return (
      <div className="flex min-h-screen bg-natural-sidebar items-center justify-center p-6">
        <motion.div 
          initial={{ opacity: 0, scale: 0.9 }} 
          animate={{ opacity: 1, scale: 1 }}
          className="w-full max-w-md bg-white rounded-[40px] shadow-2xl p-12 border border-natural-line"
        >
          <div className="text-center mb-10">
            <div className="w-16 h-16 bg-natural-sage rounded-3xl flex items-center justify-center mx-auto mb-6 shadow-xl">
              <Sparkles className="w-8 h-8 text-white" />
            </div>
            <h1 className="text-4xl font-serif italic text-natural-primary tracking-tight">Printex Local</h1>
            <p className="text-natural-stone text-xs font-bold uppercase tracking-widest mt-3">Local Network Engineering Interface</p>
          </div>

          <form onSubmit={handleLocalLogin} className="space-y-6">
            <div className="space-y-3">
              <label className="text-[10px] font-bold text-natural-stone uppercase tracking-widest text-center block">Enter your name to join session</label>
              <input 
                type="text" 
                value={localName}
                onChange={(e) => setLocalName(e.target.value)}
                placeholder="e.g. John Doe"
                className="w-full px-6 py-4 bg-natural-bg border-2 border-natural-line rounded-2xl text-center font-bold text-natural-primary focus:border-natural-sage focus:ring-4 focus:ring-natural-sage/10 outline-none transition-all"
                required
              />
            </div>
            
            <button type="submit" className="w-full py-4 bg-natural-sage text-white rounded-2xl font-bold text-xs uppercase tracking-widest hover:bg-natural-primary transition-all shadow-lg active:scale-95">
              Access Terminal
            </button>
          </form>

          <div className="relative py-8">
            <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-natural-line"></div></div>
            <div className="relative flex justify-center text-[10px] font-bold uppercase tracking-widest"><span className="bg-white px-4 text-natural-stone">Global Identity</span></div>
          </div>

          <button 
            type="button"
            onClick={handleGoogleLogin}
            className="w-full flex items-center justify-center gap-4 py-4 px-6 bg-white border-2 border-natural-line rounded-2xl hover:bg-natural-bg hover:border-natural-sage transition-all group"
          >
            <div className="w-6 h-6 flex items-center justify-center">
              <svg viewBox="0 0 24 24" className="w-5 h-5"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="#FBBC05"/><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/></svg>
            </div>
            <span className="text-sm font-bold text-natural-ink group-hover:text-natural-primary">Sign in with Google</span>
          </button>

          <p className="text-center mt-12 text-[10px] text-natural-stone font-medium leading-relaxed italic">
            By accessing this terminal, you agree to comply with the Printex Local Network Protocols.
          </p>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-natural-bg text-natural-ink font-sans">
      {/* Sidebar */}
      <aside className="w-64 fixed left-0 top-0 h-full border-r bg-natural-sidebar border-natural-line flex flex-col py-8 space-y-1 z-40">
        <div className="px-8 mb-12">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-natural-sage rounded-full flex items-center justify-center">
              <div className="w-4 h-4 bg-white rounded-full opacity-40"></div>
            </div>
            <span className="text-xl font-serif italic text-natural-primary font-bold tracking-tight">Printex</span>
          </div>
          <div className="font-sans text-[9px] font-bold uppercase tracking-[0.2em] text-natural-stone mt-2">Precision Control</div>
        </div>
        
        <nav className="flex-1 px-4 space-y-2">
          <p className="text-[10px] uppercase tracking-widest text-natural-stone font-bold mb-4 px-4">Management</p>
          <SidebarItem icon={LayoutDashboard} label="Dashboard" active={activeTab === 'Dashboard'} onClick={() => setActiveTab('Dashboard')} />
          <SidebarItem icon={Package} label="Inventory" active={activeTab === 'Inventory'} onClick={() => setActiveTab('Inventory')} />
          <SidebarItem icon={PlusSquare} label="Add Part" active={activeTab === 'Add Part'} onClick={() => setActiveTab('Add Part')} />
          <SidebarItem icon={BarChart3} label="Reports" active={activeTab === 'Reports'} onClick={() => setActiveTab('Reports')} />
          <SidebarItem icon={FileText} label="Invoices" active={activeTab === 'Invoices'} onClick={() => setActiveTab('Invoices')} />
          <SidebarItem icon={Settings} label="Settings" active={activeTab === 'Settings'} onClick={() => setActiveTab('Settings')} />
        </nav>

        <div className="mt-auto px-6 border-t border-natural-line pt-8 space-y-2">
          <button 
            onClick={() => setShowPaymentInfo(true)}
            className="flex items-center w-full px-4 py-2 text-natural-stone hover:text-natural-primary transition-colors text-[10px] font-bold uppercase tracking-widest"
          >
            <Info className="w-4 h-4 mr-3" />
            Payment Details
          </button>
          <button 
            onClick={() => setIsAiOpen(true)}
            className="flex items-center w-full px-4 py-3 bg-natural-sage text-white rounded-full transition-shadow shadow-md text-[10px] font-bold uppercase tracking-widest"
          >
            <Sparkles className="w-4 h-4 mr-3" />
            AI Assistant
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="ml-64 flex-1 flex flex-col min-h-screen">
        <header className="h-20 px-10 bg-natural-bg/80 backdrop-blur-md flex items-center justify-between sticky top-0 z-30">
          <div className="flex items-center gap-6">
            <div className="relative group">
              <Search className="absolute left-3 top-1/2 -translation-y-1/2 w-4 h-4 text-natural-stone group-focus-within:text-natural-primary transition-colors" />
              <input 
                type="text" 
                placeholder="Search catalog..."
                className="bg-white border border-natural-line rounded-full pl-10 pr-6 py-2 text-sm w-96 focus:ring-4 focus:ring-natural-sage/10 focus:border-natural-sage outline-none transition-all duration-300 shadow-sm"
                value={searchQuery}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchQuery.trim()) {
                    setRecentSearches(prev => {
                      const filtered = prev.filter(s => s !== searchQuery.trim());
                      return [searchQuery.trim(), ...filtered].slice(0, 5);
                    });
                  }
                }}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <AnimatePresence>
                {recentSearches.length > 0 && searchQuery === '' && (
                  <motion.div 
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 10 }}
                    className="absolute top-full left-0 mt-2 w-full bg-white border border-natural-line rounded-2xl shadow-xl p-4 z-50"
                  >
                    <div className="flex justify-between items-center mb-2">
                       <span className="text-[9px] font-bold text-natural-stone uppercase tracking-widest">Recent Searches</span>
                       <button onClick={() => syncSearches([])} className="text-[9px] text-red-500 font-bold uppercase hover:underline">Clear</button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {recentSearches.map((s, i) => (
                        <button 
                          key={i} 
                          onClick={() => setSearchQuery(s)}
                          className="px-3 py-1 bg-natural-bg border border-natural-line rounded-full text-xs text-natural-ink hover:bg-natural-sage hover:border-natural-sage hover:text-white transition-all flex items-center gap-1"
                        >
                          <Clock className="w-3 h-3 opacity-50" />
                          {s}
                        </button>
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
          
          <div className="flex items-center gap-6">
            <button className="p-2 text-natural-stone hover:text-natural-primary relative group">
              <Bell className="w-5 h-5" />
              {(lowStockCount + outOfStockCount) > 0 && (
                <span className="absolute top-2 right-2 w-4 h-4 bg-red-500 text-white text-[8px] flex items-center justify-center rounded-full border-2 border-natural-bg font-bold animate-pulse">
                  {lowStockCount + outOfStockCount}
                </span>
              )}
              {/* Notification Tooltip */}
              <div className="absolute top-full right-0 mt-2 w-64 bg-white border border-natural-line rounded-2xl shadow-xl opacity-0 group-hover:opacity-100 pointer-events-none transition-all z-50 p-4">
                <h4 className="text-[10px] font-bold uppercase tracking-widest text-natural-primary mb-3">System Alerts</h4>
                <div className="space-y-2">
                  {outOfStockCount > 0 && (
                    <div className="flex gap-2 items-start border-l-2 border-red-500 pl-2">
                       <span className="text-[10px] font-bold text-red-600 uppercase">Critical:</span>
                       <span className="text-[10px] text-natural-stone italic">{outOfStockCount} assets depleted.</span>
                    </div>
                  )}
                  {lowStockCount > 0 && (
                    <div className="flex gap-2 items-start border-l-2 border-natural-clay pl-2">
                       <span className="text-[10px] font-bold text-natural-clay uppercase">Low Stock:</span>
                       <span className="text-[10px] text-natural-stone italic">{lowStockCount} items below threshold.</span>
                    </div>
                  )}
                  {lowStockCount === 0 && outOfStockCount === 0 && (
                    <div className="text-[10px] text-natural-stone italic">System stable. No critical alerts.</div>
                  )}
                </div>
              </div>
            </button>
            <div className="h-8 w-[1px] bg-natural-line"></div>
            <div className="flex flex-col items-end mr-2">
               <div className="flex items-center gap-1.5">
                  <div className={`w-1.5 h-1.5 rounded-full ${isConnected ? 'bg-green-500 animate-pulse' : 'bg-red-500'}`}></div>
                  <span className="text-[10px] font-bold text-natural-primary uppercase tracking-widest leading-none">System Sync</span>
               </div>
               <span className="text-[9px] text-natural-stone font-mono mt-1">Local: {lastSync}</span>
               <span className={`text-[9px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-full mt-1 ${isAiReady ? 'bg-natural-sage/10 text-natural-sage' : 'bg-natural-clay/10 text-natural-clay'}`}>
                 {isAiReady ? 'AI Enhanced' : 'Local Mode (AI Optional)'}
               </span>
            </div>
            <div className="flex items-center gap-4">
              <button 
                onClick={handleLogout}
                className="p-2 text-natural-stone hover:text-natural-clay transition-colors"
                title="Log Out"
              >
                <LogOut className="w-5 h-5" />
              </button>
              <button className="flex items-center gap-3 group">
                <div className="w-10 h-10 rounded-full bg-natural-sidebar border-2 border-white overflow-hidden shadow-sm flex items-center justify-center text-natural-primary font-bold">
                  {user?.displayName?.[0] || user?.email?.[0]?.toUpperCase() || 'U'}
                </div>
                <div className="text-left hidden md:block">
                  <div className="text-xs font-bold text-natural-ink">{user?.displayName || 'User'}</div>
                  <div className="text-[10px] font-semibold text-natural-stone uppercase tracking-widest">{user?.email}</div>
                </div>
              </button>
            </div>
          </div>
        </header>

        <main className="p-10">
          {activeTab === 'Dashboard' && (
            <div className="space-y-10 max-w-7xl mx-auto">
              <header className="flex flex-col gap-1">
                <h1 className="text-4xl font-serif italic text-natural-primary">Operations Overview</h1>
                <p className="text-natural-stone text-sm font-medium">Tuesday, April 22nd — A day for gentle focus.</p>
              </header>

              {/* Stats Row */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
                <StatCard 
                  title="Inventory Portfolio" 
                  value={`Ksh ${totalValueKsh.toLocaleString()}`} 
                  trend={`$${totalValueUsd.toLocaleString()} USD`}
                  trendDirection="up" 
                  icon={<TrendingUp className="w-5 h-5" />}
                  color=""
                />
                <StatCard 
                  title="Low Stock Assets" 
                  value={lowStockCount.toString()} 
                  trend="Review status" 
                  trendDirection="down" 
                  icon={<AlertTriangle className="w-5 h-5" />}
                  color=""
                />
                <StatCard 
                  title="Out of Stock" 
                  value={outOfStockCount.toString()} 
                  trend="Critical path" 
                  trendDirection="down" 
                  icon={<XCircle className="w-5 h-5" />}
                  color=""
                />
                <StatCard 
                  title="Fulfillment" 
                  value="98%" 
                  trend="Optimal health" 
                  trendDirection="up" 
                  icon={<Layers className="w-5 h-5" />}
                  color=""
                />
              </div>

              {/* Main Content Grid */}
              <div className="grid grid-cols-12 gap-10">
                {/* Recent Activity Table */}
                <div className="col-span-12 lg:col-span-8">
                  <div className="bg-white border border-natural-line rounded-[32px] shadow-sm overflow-hidden flex flex-col">
                    <div className="px-8 py-6 border-b border-natural-line flex justify-between items-center bg-white">
                      <div>
                        <h2 className="text-xl font-serif italic text-natural-primary">Stock Movements</h2>
                        <p className="text-xs text-natural-stone font-bold uppercase tracking-widest mt-1">Real-time zone activity</p>
                      </div>
                      <button className="bg-natural-bg border border-natural-line px-5 py-2 rounded-full text-[10px] font-bold uppercase tracking-widest text-natural-primary hover:bg-natural-sidebar transition-colors">
                        All Records
                      </button>
                    </div>
                    <div className="overflow-x-auto relative">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-natural-bg/30">
                            <th className="px-8 py-4 text-[10px] font-bold text-natural-stone uppercase tracking-widest border-b border-natural-line">Component</th>
                            <th className="px-8 py-4 text-[10px] font-bold text-natural-stone uppercase tracking-widest border-b border-natural-line">Zone</th>
                            <th className="px-8 py-4 text-[10px] font-bold text-natural-stone uppercase tracking-widest border-b border-natural-line">Status</th>
                            <th className="px-8 py-4 text-[10px] font-bold text-natural-stone uppercase tracking-widest border-b border-natural-line text-right">Time</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-natural-line/40">
                          {parts.map((part) => (
                            <motion.tr 
                              key={part.id}
                              whileHover={{ backgroundColor: '#F7F3F0' }}
                              className="group cursor-pointer transition-colors"
                            >
                              <td className="px-8 py-5">
                                <div className="flex items-center gap-4">
                                  <div className="w-10 h-10 rounded bg-natural-bg/50 border border-natural-line shrink-0 overflow-hidden hidden sm:flex items-center justify-center">
                                    <PartImage 
                                      src={getPartImage(part)} 
                                      alt={part.partNumber} 
                                      className="w-full h-full object-cover"
                                    />
                                  </div>
                                  <div>
                                    <div className="text-sm font-bold text-natural-ink">{part.description}</div>
                                    <div className="font-mono text-[10px] text-natural-stone uppercase tracking-tighter mt-1">{part.partNumber}</div>
                                  </div>
                                </div>
                              </td>
                              <td className="px-8 py-5">
                                <div className="text-[10px] font-bold text-natural-primary bg-natural-sidebar px-2 py-1 rounded inline-block uppercase">{part.warehouse}</div>
                              </td>
                              <td className="px-8 py-5">
                                <span className={`inline-flex items-center px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-widest ${
                                  part.status === 'In Stock' ? 'bg-natural-sage/10 text-natural-sage' :
                                  part.status === 'Low Stock' ? 'bg-natural-clay/10 text-natural-clay' :
                                  'bg-red-100 text-red-600'
                                }`}>
                                  {part.status}
                                </span>
                              </td>
                            <td className="px-8 py-5 text-right text-xs font-bold text-natural-stone italic">
                              {part.priceKsh > 0 ? `Ksh ${part.priceKsh.toLocaleString()}` : `$${part.priceUsd.toFixed(2)}`}
                            </td>
                            </motion.tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>

                {/* Quick Actions & AI Card */}
                <div className="col-span-12 lg:col-span-4 space-y-8">
                  {/* AI Prediction Widget */}
                  <div className="bg-natural-sage text-white rounded-[32px] p-8 shadow-sm relative overflow-hidden group">
                    <div className="relative z-10">
                      <div className="flex items-center gap-3 mb-6">
                        <div className="p-3 bg-white/20 rounded-2xl backdrop-blur-sm">
                          <Sparkles className="w-5 h-5 text-white" />
                        </div>
                        <div>
                          <h3 className="text-lg font-serif italic">Printex Intelligence</h3>
                          <p className="text-[10px] uppercase font-bold tracking-widest opacity-70">Inventory Prediction</p>
                        </div>
                      </div>
                      <div className="bg-white/10 backdrop-blur-sm p-5 rounded-2xl border border-white/10 mb-8">
                        <p className="text-sm leading-relaxed font-serif italic">
                          "Shortage alert: PR-9023-B lead times have increased by 14 days. I recommend placing an expedited restock request immediately."
                        </p>
                      </div>
                      <button 
                        onClick={() => setIsAiOpen(true)}
                        className="w-full py-4 bg-white text-natural-primary font-bold rounded-full hover:bg-natural-bg transition-colors flex items-center justify-center gap-2 text-xs uppercase tracking-widest shadow-lg"
                      >
                        Action Prediction
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Actions Grid */}
                  <div className="bg-natural-sidebar/50 rounded-[32px] border border-natural-line p-8 text-center flex flex-col gap-4">
                    <div className="text-natural-clay text-2xl">✍</div>
                    <h3 className="text-lg font-serif italic text-natural-primary">Operational Tasks</h3>
                    <p className="text-sm text-natural-ink italic">Manage stock levels and distribution notes.</p>
                    <div className="space-y-3 mt-2">
                      <button className="flex items-center justify-between w-full p-4 bg-white border border-natural-line rounded-full hover:bg-natural-sage hover:text-white transition-all group">
                        <div className="flex items-center gap-3">
                          <PlusSquare className="w-5 h-5 opacity-60" />
                          <span className="text-xs font-bold uppercase tracking-widest">Receive Assets</span>
                        </div>
                        <ArrowUpRight className="w-4 h-4 opacity-30 group-hover:opacity-100" />
                      </button>
                      <button className="flex items-center justify-between w-full p-4 bg-white border border-natural-line rounded-full hover:bg-natural-sage hover:text-white transition-all group">
                        <div className="flex items-center gap-3">
                          <FileText className="w-5 h-5 opacity-60" />
                          <span className="text-xs font-bold uppercase tracking-widest">Dispatch Note</span>
                        </div>
                        <ArrowUpRight className="w-4 h-4 opacity-30 group-hover:opacity-100" />
                      </button>
                      <button 
                        onClick={() => {
                          const input = document.createElement('input');
                          input.type = 'file';
                          input.accept = 'application/pdf';
                          input.onchange = (e: any) => {
                            const file = e.target.files[0];
                            if (file) handleInvoiceUpload(file);
                          };
                          input.click();
                        }}
                        className="flex items-center justify-between w-full p-4 bg-white border border-natural-line rounded-full hover:bg-natural-sage hover:text-white transition-all group"
                      >
                        <div className="flex items-center gap-3">
                          <Upload className="w-5 h-5 opacity-60" />
                          <span className="text-xs font-bold uppercase tracking-widest">Import Invoice</span>
                        </div>
                        <ArrowUpRight className="w-4 h-4 opacity-30 group-hover:opacity-100" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'Inventory' && (
             <div className="max-w-7xl mx-auto">
               <div className="flex justify-between items-center mb-10">
                 <div>
                   <h1 className="text-4xl font-serif italic text-natural-primary">Asset Catalog</h1>
                   <div className="flex items-center gap-3 mt-2">
                     <p className="text-xs font-bold text-natural-stone uppercase tracking-widest">Comprehensive system inventory</p>
                     <button 
                       onClick={() => setShowPortfolio(!showPortfolio)}
                       className="flex items-center px-2 py-1 bg-natural-sidebar rounded-full border border-natural-line hover:border-natural-sage transition-colors text-[9px] font-bold text-natural-stone uppercase tracking-widest"
                     >
                       {showPortfolio ? 'Hide Portfolio' : 'Show Portfolio'}
                     </button>
                   </div>
                 </div>
                 <button 
                  onClick={() => setActiveTab('Add Part')}
                  className="bg-natural-sage text-white px-8 py-3 rounded-full font-bold text-[10px] uppercase tracking-widest flex items-center gap-2 hover:bg-natural-primary transition-all shadow-lg"
                 >
                   <PlusSquare className="w-4 h-4" />
                   Add Asset
                 </button>
               </div>
                            <div className="bg-white border border-natural-line rounded-[32px] shadow-sm overflow-hidden flex flex-col">
                 <AnimatePresence>
                   {showPortfolio && (
                     <motion.div 
                       initial={{ height: 0, opacity: 0 }}
                       animate={{ height: 'auto', opacity: 1 }}
                       exit={{ height: 0, opacity: 0 }}
                       className="border-b border-natural-line overflow-hidden"
                     >
                       <div className="p-8 bg-natural-sidebar/20 grid grid-cols-4 gap-8">
                         <div className="flex flex-col">
                           <span className="text-[9px] font-bold text-natural-stone uppercase tracking-widest mb-1 opacity-60">Filtered Count</span>
                           <span className="text-2xl font-serif italic text-natural-primary">{filteredParts.length} Assets</span>
                         </div>
                         <div className="flex flex-col">
                           <span className="text-[9px] font-bold text-natural-stone uppercase tracking-widest mb-1 opacity-60">Total Qty</span>
                           <span className="text-2xl font-serif italic text-natural-primary">{filteredParts.reduce((acc, p) => acc + p.quantity, 0).toLocaleString()} Units</span>
                         </div>
                         <div className="flex flex-col">
                           <span className="text-[9px] font-bold text-natural-stone uppercase tracking-widest mb-1 opacity-60">Ksh Valuation</span>
                           <span className="text-2xl font-serif italic text-natural-primary">{filteredParts.reduce((acc, p) => acc + (p.priceKsh * p.quantity), 0).toLocaleString()}</span>
                         </div>
                         <div className="flex flex-col">
                           <span className="text-[9px] font-bold text-natural-stone uppercase tracking-widest mb-1 opacity-60">USD Valuation</span>
                           <span className="text-2xl font-serif italic text-natural-primary">${filteredParts.reduce((acc, p) => acc + (p.priceUsd * p.quantity), 0).toLocaleString()}</span>
                         </div>
                       </div>
                     </motion.div>
                   )}
                 </AnimatePresence>
                 <div className="p-6 border-b border-natural-line flex gap-4 bg-natural-bg/30">
                    <div className="flex-1 relative">
                      <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-natural-stone" />
                      <input 
                        type="text" 
                        placeholder="Filter catalog..." 
                        className="w-full pl-12 pr-6 py-3 text-sm bg-white border border-natural-line rounded-full focus:ring-4 focus:ring-natural-sage/10 focus:border-natural-sage outline-none transition-all"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                      />
                    </div>
                    <select 
                      value={categoryFilter}
                      onChange={(e) => setCategoryFilter(e.target.value)}
                      className="bg-white px-6 py-3 text-xs border border-natural-line rounded-full focus:ring-4 focus:ring-natural-sage/10 focus:border-natural-sage outline-none font-bold text-natural-stone uppercase tracking-widest"
                    >
                      <option value="All Categories">All Categories</option>
                      {sortedCategories.map(cat => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                    </select>
                 </div>
                 <div className="overflow-x-auto relative">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-natural-bg/10 text-natural-primary">
                           <th className="px-8 py-5 border-b border-natural-line w-12 text-center">
                              <button 
                                onClick={() => toggleSelectAll(displayParts)}
                                className={`w-5 h-5 rounded border-2 border-natural-line flex items-center justify-center transition-colors ${displayParts.length > 0 && displayParts.every(p => selectedPartIds.includes(p.id)) ? 'bg-natural-sage border-natural-sage text-white' : 'hover:border-natural-sage'}`}
                              >
                                {displayParts.length > 0 && displayParts.every(p => selectedPartIds.includes(p.id)) && <Check className="w-3 h-3" />}
                              </button>
                           </th>
                          <th className="px-8 py-5 text-[10px] font-bold text-natural-stone uppercase tracking-widest border-b border-natural-line">Asset Details</th>
                          <th className="px-8 py-5 text-[10px] font-bold text-natural-stone uppercase tracking-widest border-b border-natural-line">Zone</th>
                          <th className="px-8 py-5 text-[10px] font-bold text-natural-stone uppercase tracking-widest border-b border-natural-line text-right">Qty</th>
                          <th className="px-8 py-5 text-[10px] font-bold text-natural-stone uppercase tracking-widest border-b border-natural-line text-right">Ksh</th>
                          <th className="px-8 py-5 text-[10px] font-bold text-natural-stone uppercase tracking-widest border-b border-natural-line text-right">USD</th>
                          <th className="px-8 py-5 text-[10px] font-bold text-natural-stone uppercase tracking-widest border-b border-natural-line">Status</th>
                          <th className="px-8 py-5 border-b border-natural-line"></th>
                        </tr>
                      </thead>
                       <tbody className="divide-y divide-natural-line/40">
                         {displayParts.map(part => (
                           <tr 
                             key={part.id} 
                             className={`hover:bg-natural-bg/40 group transition-colors ${selectedPartIds.includes(part.id) ? 'bg-natural-sage/5' : ''}`}
                           >
                             <td className="px-8 py-6">
                               <input 
                                 type="checkbox" 
                                 className="w-4 h-4 rounded border-natural-line text-natural-sage focus:ring-natural-sage cursor-pointer"
                                 checked={selectedPartIds.includes(part.id)}
                                 onChange={() => togglePartSelection(part.id)}
                               />
                             </td>
                             <td className="px-8 py-6">
                               <div className="flex items-start gap-4">
                        <div className="w-12 h-12 rounded bg-natural-bg/50 border border-natural-line shrink-0 overflow-hidden hidden sm:flex items-center justify-center">
                          <PartImage 
                            src={getPartImage(part)} 
                            alt={part.partNumber} 
                            className="w-full h-full object-cover"
                          />
                        </div>
                                 <div>
                                   <div className="text-sm font-bold text-natural-ink">{part.description}</div>
                                   <div className="font-mono text-[10px] text-natural-stone uppercase tracking-tighter mt-1">{part.partNumber} — {part.category}</div>
                                   {part.history.length > 0 && (
                                     <div className="mt-2 flex items-center gap-2">
                                       <Clock className="w-3 h-3 text-natural-stone opacity-50" />
                                       <span className="text-[9px] font-bold text-natural-stone uppercase tracking-widest opacity-70">
                                         Recent: {part.history[part.history.length - 1].action} ({new Date(part.history[part.history.length - 1].date).toLocaleDateString()})
                                       </span>
                                     </div>
                                   )}
                                 </div>
                               </div>
                             </td>
                            <td className="px-8 py-6">
                              <span className="text-[10px] font-bold text-natural-primary bg-natural-sidebar px-2 py-1 rounded inline-block uppercase">{part.warehouse}</span>
                            </td>
                            <td className="px-8 py-6 text-right">
                              <div className="text-sm font-bold text-natural-ink">{part.quantity}</div>
                            </td>
                            <td className="px-8 py-6 text-[10px] font-mono text-natural-stone italic text-right">
                              {part.priceKsh > 0 ? part.priceKsh.toLocaleString() : '-'}
                            </td>
                            <td className="px-8 py-6 text-[10px] font-mono text-natural-stone italic text-right">
                              {part.priceUsd > 0 ? `$${part.priceUsd.toFixed(2)}` : '-'}
                            </td>
                            <td className="px-8 py-6">
                               <span className={`inline-flex px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-widest ${
                                 part.status === 'In Stock' ? 'text-natural-sage bg-natural-sage/10' :
                                 part.status === 'Low Stock' ? 'text-natural-clay bg-natural-clay/10' :
                                 'text-red-600 bg-red-100'
                               }`}>
                                 {part.status}
                               </span>
                            </td>
                            <td className="px-8 py-6 text-right">
                               <div className="flex items-center justify-end gap-2">
                                 <button 
                                   onClick={() => togglePartSelection(part.id)}
                                   className={`px-4 py-1.5 rounded-full text-[9px] font-bold uppercase tracking-widest transition-all ${
                                     selectedPartIds.includes(part.id) 
                                       ? 'bg-natural-primary text-white' 
                                       : 'bg-natural-bg text-natural-stone hover:text-natural-primary border border-natural-line'
                                   }`}
                                 >
                                   {selectedPartIds.includes(part.id) ? 'Selected' : 'Add to Dispatch'}
                                 </button>
                                 <button 
                                   onClick={() => setSelectedPartForHistory(part)}
                                   className="p-2 text-natural-stone hover:text-natural-primary hover:bg-natural-bg rounded-full transition-all"
                                   title="View History Log"
                                 >
                                   <History className="w-4 h-4" />
                                 </button>
                                 <button 
                                   onClick={() => generatePartPDF(part)}
                                   className="p-2 text-natural-stone hover:text-natural-primary hover:bg-natural-bg rounded-full transition-all"
                                   title="Download Quote PDF"
                                 >
                                   <FileDown className="w-4 h-4" />
                                 </button>
                               </div>
                            </td>
                           </tr>
                         ))}
                       </tbody>
                    </table>

                    <AnimatePresence>
                      {selectedPartIds.length > 0 && (
                        <motion.div 
                          initial={{ x: '-50%', y: 100, opacity: 0 }}
                          animate={{ x: '-50%', y: 0, opacity: 1 }}
                          exit={{ x: '-50%', y: 100, opacity: 0 }}
                          className="fixed bottom-10 left-1/2 bg-natural-primary text-white px-8 py-4 rounded-full shadow-2xl z-50 flex items-center gap-8 border border-white/10 backdrop-blur-xl"
                        >
                          <div className="flex items-center gap-3 pr-8 border-r border-white/20">
                            <span className="text-xl font-serif italic">{selectedPartIds.length}</span>
                            <span className="text-[10px] uppercase font-bold tracking-widest opacity-60">Assets Selected</span>
                          </div>
                          <div className="flex gap-4">
                            <button 
                              onClick={() => {
                                const selParts = parts.filter(p => selectedPartIds.includes(p.id));
                                setInvoiceModal({ isOpen: true, type: 'Dispatch Note', partsToProcess: selParts });
                              }}
                              className="px-6 py-2 bg-white/10 hover:bg-white/20 rounded-full text-[10px] font-bold uppercase tracking-widest transition-all border border-white/10 flex items-center gap-2"
                            >
                              <FileText className="w-3 h-3" />
                              Dispatch Note
                            </button>
                             <button 
                              onClick={() => {
                                const selParts = parts.filter(p => selectedPartIds.includes(p.id));
                                setInvoiceModal({ isOpen: true, type: 'Proforma Invoice', partsToProcess: selParts });
                              }}
                              className="px-6 py-2 bg-blue-100 text-blue-600 rounded-full text-[10px] font-bold uppercase tracking-widest transition-all hover:bg-blue-200 flex items-center gap-2"
                            >
                              <FileText className="w-3 h-3" />
                              Proforma
                            </button>
                            <button 
                              onClick={() => {
                                const selParts = parts.filter(p => selectedPartIds.includes(p.id));
                                setInvoiceDrafts(prev => [{
                                  id: `DRAFT-${Math.floor(Math.random() * 10000)}`,
                                  date: new Date().toISOString(),
                                  parts: selParts,
                                  totalKsh: selParts.reduce((acc, p) => acc + (p.priceKsh * p.quantity), 0)
                                }, ...prev]);
                                setSelectedPartIds([]);
                                alert('Selection saved as draft in Document Center.');
                              }}
                              className="px-6 py-2 border border-natural-line text-natural-stone rounded-full text-[10px] font-bold uppercase tracking-widest transition-all hover:bg-white flex items-center gap-2"
                            >
                              <Clock className="w-3 h-3" />
                              Save Draft
                            </button>
                            <button 
                              onClick={() => {
                                const selParts = parts.filter(p => selectedPartIds.includes(p.id));
                                setInvoiceModal({ isOpen: true, type: 'Invoice', partsToProcess: selParts });
                              }}
                              className="px-6 py-2 bg-natural-sage text-white rounded-full text-[10px] font-bold uppercase tracking-widest transition-all shadow-lg hover:scale-105 active:scale-95 flex items-center gap-2"
                            >
                              <ArrowUpRight className="w-3 h-3" />
                              Final Invoice
                            </button>
                            <button 
                              onClick={() => setSelectedPartIds([])}
                              className="px-4 py-2 text-[10px] font-bold uppercase tracking-widest opacity-60 hover:opacity-100 transition-all"
                            >
                              Clear
                            </button>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                 </div>
               </div>
             </div>
          )}

          {activeTab === 'Add Part' && (
            <div className="max-w-3xl mx-auto">
                  <div className="flex justify-between items-center mb-10">
                    <div>
                      <h1 className="text-4xl font-serif italic text-natural-primary">Asset Registration</h1>
                      <p className="text-xs font-bold text-natural-stone uppercase tracking-widest mt-2">Introduce new components to the master catalog</p>
                    </div>
                    <label className="bg-natural-sage text-white px-6 py-3 rounded-full font-bold text-[10px] uppercase tracking-widest cursor-pointer hover:bg-natural-primary transition-all shadow-md flex items-center gap-2">
                       <FileText className="w-4 h-4" /> Import CSV / JSON
                       <input type="file" accept=".csv,.json" className="hidden" onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const reader = new FileReader();
                          reader.onload = (ev) => {
                            const text = ev.target?.result as string;
                            if (file.name.endsWith('.json')) {
                               try {
                                  let parsed = JSON.parse(text);
                                  if (Array.isArray(parsed)) {
                                     syncParts([...parsed, ...parts]);
                                     alert(`Imported ${parsed.length} items from JSON.`);
                                  }
                               } catch (err) { alert('Invalid JSON file format.'); }
                            } else if (file.name.endsWith('.csv')) {
                               // simple CSV parser
                               const lines = text.split('\n').filter(l => l.trim().length > 0);
                               if (lines.length > 1) { // has headers
                                  const headers = lines[0].split(',').map(h => h.trim().toLowerCase());
                                  const incomingParts: Part[] = [];
                                  
                                  for(let i = 1; i < lines.length; i++) {
                                      const row = lines[i].split(',').map(c => c.trim());
                                      // map logic
                                      const pNumber = row[headers.indexOf('partnumber')] || `IMP-${Math.floor(Math.random() * 9999)}`;
                                      const desc = row[headers.indexOf('description')] || 'Imported Part';
                                      const cat = row[headers.indexOf('category')] || 'Unknown';
                                      const qty = parseInt(row[headers.indexOf('quantity')] || '0');
                                      const priceK = parseFloat(row[headers.indexOf('priceksh')] || '0');
                                      const priceU = parseFloat(row[headers.indexOf('priceusd')] || '0');
                                      const wh = row[headers.indexOf('warehouse')] || 'WH-North';
                                      
                                      incomingParts.push({
                                        id: Math.random().toString(36).substr(2, 9),
                                        partNumber: pNumber,
                                        description: desc,
                                        category: cat,
                                        warehouse: wh,
                                        quantity: isNaN(qty) ? 0 : qty,
                                        priceKsh: isNaN(priceK) ? 0 : priceK,
                                        priceUsd: isNaN(priceU) ? 0 : priceU,
                                        status: qty > 10 ? 'In Stock' : (qty > 0 ? 'Low Stock' : 'Out of Stock'),
                                        lastAction: 'Imported',
                                        history: [{
                                            id: `h-imp-${Date.now()}-${i}`,
                                            date: new Date().toISOString(),
                                            action: 'Creation',
                                            quantity: isNaN(qty) ? 0 : qty,
                                            user: user?.displayName || 'Importer',
                                            note: 'Bulk CSV Import'
                                        }]
                                      });
                                  }
                                  syncParts([...incomingParts, ...parts]);
                                  alert(`Successfully imported ${incomingParts.length} parts from CSV!`);
                               }
                            }
                          };
                          reader.readAsText(file);
                       }} />
                    </label>
                  </div>
              
              <div className="bg-white border border-natural-line rounded-[32px] shadow-sm p-10">
                  <form className="space-y-8" onSubmit={(e) => {
                  e.preventDefault();
                  const formData = new FormData(e.currentTarget);
                  const newPart: Part = {
                    id: Math.random().toString(36).substr(2, 9),
                    partNumber: formData.get('partNumber') as string,
                    description: formData.get('description') as string,
                    category: formData.get('category') as string,
                    warehouse: formData.get('warehouse') as string,
                    quantity: Number(formData.get('quantity')),
                    priceKsh: Number(formData.get('priceKsh')),
                    priceUsd: Number(formData.get('priceUsd')),
                    status: Number(formData.get('quantity')) > 10 ? 'In Stock' : (Number(formData.get('quantity')) > 0 ? 'Low Stock' : 'Out of Stock'),
                    image: addPartImage || undefined,
                    lastAction: 'Just now',
                    history: [
                      {
                        id: `h-new-${Date.now()}`,
                        date: new Date().toISOString(),
                        action: 'Creation',
                        quantity: Number(formData.get('quantity')),
                        user: user?.displayName || 'Authorized User',
                        note: 'New asset registered in catalog'
                      }
                    ]
                  };
                  syncParts([newPart, ...parts]);
                  setAddPartNumber('');
                  setAddPartDescriptor('');
                  setAddPartImage('');
                  setActiveTab('Inventory');
                }}>
                  
                  <div className="space-y-3 mb-8">
                     <label className="text-[10px] font-bold uppercase tracking-widest text-natural-stone ml-1">Asset Photo (Optional)</label>
                     <div className="flex items-center gap-6">
                        <label className="cursor-pointer w-24 h-24 bg-natural-bg/30 border-2 border-dashed border-natural-line rounded-2xl flex items-center justify-center hover:border-natural-sage transition-all relative overflow-hidden group">
                            {addPartImage ? (
                                <img src={addPartImage} alt="Preview" className="w-full h-full object-cover group-hover:opacity-50" />
                            ) : (
                                <PlusSquare className="w-6 h-6 text-natural-stone group-hover:text-natural-sage" />
                            )}
                            <input type="file" accept="image/*" className="hidden" onChange={(e) => handleImageUpload(e, setAddPartImage)} />
                        </label>
                        <p className="text-[11px] text-natural-stone italic">Tap to upload or take a photo<br/>using your phone's camera.</p>
                     </div>
                  </div>

                  <div className="grid grid-cols-2 gap-8">
                    <div className="space-y-3">
                      <div className="flex justify-between items-end">
                        <label className="text-[10px] font-bold uppercase tracking-widest text-natural-stone ml-1">Asset ID</label>
                        <button 
                          type="button" 
                          onClick={handleSuggestPartNumber} 
                          disabled={!addPartDescriptor || isSuggestingPartNum}
                          className="text-[10px] font-bold uppercase tracking-widest text-natural-sage flex items-center gap-1 hover:text-natural-primary disabled:opacity-50 transition-colors"
                        >
                          {isSuggestingPartNum ? <div className="w-3 h-3 border-2 border-natural-sage border-t-transparent rounded-full animate-spin"></div> : <Sparkles className="w-3 h-3" />}
                          AI Suggest
                        </button>
                      </div>
                      <input name="partNumber" value={addPartNumber} onChange={(e) => setAddPartNumber(e.target.value)} type="text" placeholder="e.g. PR-001" className="w-full px-5 py-4 bg-natural-bg/30 border border-natural-line rounded-2xl text-sm font-bold uppercase focus:ring-4 focus:ring-natural-sage/10 focus:border-natural-sage outline-none" required />
                    </div>
                    <div className="space-y-3">
                      <label className="text-[10px] font-bold uppercase tracking-widest text-natural-stone ml-1">Category</label>
                      <select name="category" className="w-full px-5 py-4 bg-natural-bg/30 border border-natural-line rounded-2xl text-sm font-bold focus:ring-4 focus:ring-natural-sage/10 focus:border-natural-sage outline-none" required>
                        {sortedCategories.map(cat => (
                          <option key={cat}>{cat}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div className="flex justify-between items-end">
                      <label className="text-[10px] font-bold uppercase tracking-widest text-natural-stone ml-1">Description</label>
                      <button 
                        type="button" 
                        onClick={handleEnhanceDescription} 
                        disabled={!addPartNumber || isEnhancingDesc}
                        className="text-[10px] font-bold uppercase tracking-widest text-natural-sage flex items-center gap-1 hover:text-natural-primary disabled:opacity-50 transition-colors"
                      >
                        {isEnhancingDesc ? <div className="w-3 h-3 border-2 border-natural-sage border-t-transparent rounded-full animate-spin"></div> : <Sparkles className="w-3 h-3" />}
                        AI Enhance
                      </button>
                    </div>
                    <textarea name="description" value={addPartDescriptor} onChange={(e) => setAddPartDescriptor(e.target.value)} placeholder="The soul of this component..." className="w-full px-5 py-4 bg-natural-bg/30 border border-natural-line rounded-2xl text-sm min-h-[120px] italic focus:ring-4 focus:ring-natural-sage/10 focus:border-natural-sage outline-none focus:bg-white transition-all" required />
                  </div>

                  <div className="grid grid-cols-4 gap-8">
                    <div className="space-y-3">
                      <label className="text-[10px] font-bold uppercase tracking-widest text-natural-stone ml-1">Initial Qty</label>
                      <input name="quantity" type="number" placeholder="0" className="w-full px-5 py-4 bg-natural-bg/30 border border-natural-line rounded-2xl text-sm font-bold focus:ring-4 focus:ring-natural-sage/10 focus:border-natural-sage outline-none" required />
                    </div>
                    <div className="space-y-3">
                      <label className="text-[10px] font-bold uppercase tracking-widest text-natural-stone ml-1">Price (Ksh)</label>
                      <input name="priceKsh" type="number" placeholder="0" className="w-full px-5 py-4 bg-natural-bg/30 border border-natural-line rounded-2xl text-sm font-mono focus:ring-4 focus:ring-natural-sage/10 focus:border-natural-sage outline-none" required />
                    </div>
                    <div className="space-y-3">
                      <label className="text-[10px] font-bold uppercase tracking-widest text-natural-stone ml-1">Price (USD)</label>
                      <input name="priceUsd" type="number" step="0.01" placeholder="0.00" className="w-full px-5 py-4 bg-natural-bg/30 border border-natural-line rounded-2xl text-sm font-mono focus:ring-4 focus:ring-natural-sage/10 focus:border-natural-sage outline-none" required />
                    </div>
                    <div className="space-y-3">
                      <label className="text-[10px] font-bold uppercase tracking-widest text-natural-stone ml-1">Zone</label>
                      <select name="warehouse" className="w-full px-5 py-4 bg-natural-bg/30 border border-natural-line rounded-2xl text-sm font-bold focus:ring-4 focus:ring-natural-sage/10 focus:border-natural-sage outline-none" required>
                        <option>WH-North</option>
                        <option>WH-South</option>
                        <option>WH-East</option>
                        <option>WH-West</option>
                      </select>
                    </div>
                  </div>

                  <div className="pt-10 border-t border-natural-line flex gap-6">
                    <button 
                      type="button"
                      onClick={() => setActiveTab('Dashboard')}
                      className="flex-1 py-4 border border-natural-line text-natural-stone rounded-full font-bold text-[10px] uppercase tracking-widest hover:bg-natural-bg transition-colors"
                    >
                      Cancel
                    </button>
                    <button 
                      type="submit"
                      className="flex-[2] py-4 bg-natural-primary text-white rounded-full font-bold text-[10px] uppercase tracking-widest hover:bg-natural-sage transition-all shadow-lg active:scale-95"
                    >
                      Register Asset
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {activeTab === 'Reports' && (
            <div className="max-w-6xl mx-auto space-y-10">
              <header className="flex justify-between items-end">
                <div>
                  <h1 className="text-4xl font-serif italic text-natural-primary">Intelligence Reports</h1>
                  <p className="text-xs font-bold text-natural-stone uppercase tracking-widest mt-2">Analytical insights & stock health</p>
                </div>
                <button 
                  onClick={() => {
                    const lowStockParts = parts.filter(p => p.status === 'Low Stock' || p.status === 'Out of Stock');
                    generateBulkPDF(lowStockParts, 'Dispatch Note');
                  }}
                  className="bg-natural-clay text-white px-8 py-3 rounded-full font-bold text-[10px] uppercase tracking-widest flex items-center gap-2 hover:bg-natural-primary transition-all shadow-lg"
                >
                  <FileDown className="w-4 h-4" />
                  Download Low Stock Report
                </button>
              </header>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                <div className="bg-white border border-natural-line rounded-[32px] p-8 shadow-sm">
                  <div className="text-[10px] font-bold text-natural-stone uppercase tracking-widest mb-4">Total Asset Classes</div>
                  <div className="text-5xl font-serif italic text-natural-primary">{parts.length}</div>
                  <div className="mt-4 text-xs text-natural-stone italic">Total unique part numbers in catalog.</div>
                </div>
                <div className="bg-white border border-natural-line rounded-[32px] p-8 shadow-sm">
                  <div className="text-[10px] font-bold text-natural-sage uppercase tracking-widest mb-4">Healthy Stock Level</div>
                  <div className="text-5xl font-serif italic text-natural-sage">{parts.filter(p => p.status === 'In Stock').length}</div>
                  <div className="mt-4 text-xs text-natural-stone italic">Items with quantity ≥ 10 units.</div>
                </div>
                <div className="bg-white border border-natural-line rounded-[32px] p-8 shadow-sm">
                  <div className="text-[10px] font-bold text-red-600 uppercase tracking-widest mb-4">Out of Stock Alert</div>
                  <div className="text-5xl font-serif italic text-red-600">{outOfStockCount}</div>
                  <div className="mt-4 text-xs text-natural-stone italic">Critical assets requiring immediate restock.</div>
                </div>
              </div>

              <div className="bg-white border border-natural-line rounded-[32px] p-10 shadow-sm">
                <h3 className="text-xl font-serif italic text-natural-primary mb-6">Category Distribution</h3>
                <div className="space-y-4">
                  {Object.entries(parts.reduce((acc, p) => {
                    acc[p.category] = (acc[p.category] || 0) + 1;
                    return acc;
                  }, {} as Record<string, number>)).map(([cat, count]) => (
                    <div key={cat} className="flex items-center gap-4">
                      <div className="text-xs font-bold text-natural-ink w-40">{cat}</div>
                      <div className="flex-1 h-3 bg-natural-bg rounded-full overflow-hidden">
                        <div 
                          className="h-full bg-natural-sage transition-all duration-1000" 
                          style={{ width: `${((count as number) / parts.length) * 100}%` }}
                        />
                      </div>
                      <div className="text-xs font-mono text-natural-stone">{count}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'Invoices' && (
            <div className="max-w-6xl mx-auto space-y-10">
              <header>
                <h1 className="text-4xl font-serif italic text-natural-primary">Document Center</h1>
                <p className="text-xs font-bold text-natural-stone uppercase tracking-widest mt-2">Generated invoices & dispatch history</p>
              </header>

              <div className="bg-white border border-natural-line rounded-[32px] shadow-sm overflow-hidden min-h-[400px]">
                <div className="p-8 border-b border-natural-line flex items-center justify-between bg-natural-sidebar/5">
                   <h2 className="text-xl font-serif italic text-natural-primary">Official Records</h2>
                   <span className="text-[10px] font-bold text-natural-stone uppercase tracking-widest">{generatedInvoices.length} Documents</span>
                </div>
                {generatedInvoices.length === 0 ? (
                  <div className="flex flex-col items-center justify-center p-20 text-center">
                    <FileText className="w-16 h-16 text-natural-line mb-6" />
                    <h3 className="text-xl font-serif italic text-natural-stone">No documents generated yet</h3>
                    <p className="text-sm text-natural-stone/60 max-w-xs mt-2 italic">Select items in the inventory and click 'Final Invoice' to start building your archive.</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-natural-bg/30">
                          <th className="px-8 py-5 text-[10px] font-bold text-natural-stone uppercase tracking-widest border-b border-natural-line">Reference</th>
                          <th className="px-8 py-5 text-[10px] font-bold text-natural-stone uppercase tracking-widest border-b border-natural-line">Type</th>
                          <th className="px-8 py-5 text-[10px] font-bold text-natural-stone uppercase tracking-widest border-b border-natural-line">Assets</th>
                          <th className="px-8 py-5 text-[10px] font-bold text-natural-stone uppercase tracking-widest border-b border-natural-line">Recipient</th>
                          <th className="px-8 py-5 text-[10px] font-bold text-natural-stone uppercase tracking-widest border-b border-natural-line">Total (Ksh)</th>
                          <th className="px-8 py-5 text-[10px] font-bold text-natural-stone uppercase tracking-widest border-b border-natural-line text-right">Date</th>
                          <th className="px-8 py-5 border-b border-natural-line"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-natural-line/40">
                        {generatedInvoices.map((inv) => (
                          <tr key={inv.id} className="hover:bg-natural-bg/40 transition-colors">
                            <td className="px-8 py-6 text-sm font-bold text-natural-ink">{inv.id}</td>
                            <td className="px-8 py-6">
                              <span className={`text-[10px] font-bold uppercase tracking-widest px-3 py-1 rounded-full ${
                                inv.type === 'Invoice' ? 'bg-blue-100 text-blue-600' : 
                                inv.type === 'Proforma Invoice' ? 'bg-cyan-100 text-cyan-600' :
                                'bg-green-100 text-green-600'}`}>
                                {inv.type}
                              </span>
                            </td>
                            <td className="px-8 py-6 text-xs text-natural-stone font-bold">{inv.partsCount} Items</td>
                            <td className="px-8 py-6 text-xs text-natural-stone font-bold italic">{inv.customer || '—'}</td>
                            <td className="px-8 py-6 text-sm font-mono font-bold text-natural-primary">{inv.totalKsh.toLocaleString()}</td>
                            <td className="px-8 py-6 text-right text-[10px] font-mono text-natural-stone">{new Date(inv.date).toLocaleDateString()}</td>
                            <td className="px-8 py-6 text-right">
                               <button 
                                 onClick={() => generateBulkPDF(inv.parts, inv.type as any)}
                                 className="p-2 text-natural-stone hover:text-natural-primary transition-colors"
                                 title="Print Record"
                               >
                                 <Printer className="w-4 h-4" />
                               </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Drafts Section */}
              <div className="bg-white border border-natural-line rounded-[32px] shadow-sm overflow-hidden min-h-[200px]">
                <div className="p-8 border-b border-natural-line flex items-center justify-between bg-natural-sidebar/5">
                   <h2 className="text-xl font-serif italic text-natural-clay">Selection Drafts</h2>
                   <span className="text-[10px] font-bold text-natural-stone uppercase tracking-widest">{invoiceDrafts.length} Pending</span>
                </div>
                {invoiceDrafts.length === 0 ? (
                  <div className="flex flex-col items-center justify-center p-12 text-center">
                    <Clock className="w-10 h-10 text-natural-line mb-4" />
                    <p className="text-sm text-natural-stone italic">No draft selections currently saved.</p>
                  </div>
                ) : (
                  <div className="divide-y divide-natural-line/40">
                    {invoiceDrafts.map((draft) => (
                      <div key={draft.id} className="p-8 flex items-center justify-between hover:bg-natural-bg/20 transition-colors">
                        <div>
                          <div className="text-sm font-bold text-natural-ink">{draft.id}</div>
                          <div className="text-[10px] text-natural-stone uppercase tracking-widest font-bold mt-1">
                            {draft.parts.length} Items Selected — Est. {draft.totalKsh.toLocaleString()} Ksh
                          </div>
                        </div>
                        <div className="flex items-center gap-4">
                           <span className="text-[10px] font-mono text-natural-stone">{new Date(draft.date).toLocaleString()}</span>
                           <button 
                             onClick={() => {
                               setSelectedPartIds(draft.parts.map(p => p.id));
                               setActiveTab('Inventory');
                             }}
                             className="px-6 py-2 bg-natural-primary text-white rounded-full text-[10px] font-bold uppercase tracking-widest hover:bg-natural-sage transition-all"
                           >
                             Resume
                           </button>
                           <button 
                             onClick={() => syncDrafts(invoiceDrafts.filter(d => d.id !== draft.id))}
                             className="p-2 text-natural-clay hover:bg-red-50 rounded-full transition-colors"
                           >
                             <XCircle className="w-4 h-4" />
                           </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'Settings' && (
            <div className="max-w-6xl mx-auto space-y-12 pb-20">
               <header className="flex flex-col gap-1">
                  <h1 className="text-4xl font-serif italic text-natural-primary">Console Preferences</h1>
                  <p className="text-natural-stone text-sm font-medium">Fine-tune your industrial intelligence terminal.</p>
                </header>

                <div className="grid grid-cols-12 gap-10">
                  <div className="col-span-12 lg:col-span-7 space-y-10">
                    <div className="bg-white border border-natural-line rounded-[32px] p-10 shadow-sm relative overflow-hidden">
                      <div className="absolute top-0 right-0 p-8 opacity-10">
                        <UserIcon className="w-24 h-24 text-natural-primary" />
                      </div>
                      <form className="space-y-8" onSubmit={(e) => {
                        e.preventDefault();
                        const formData = new FormData(e.currentTarget);
                        syncSettings({
                          ...settings,
                          profile: {
                            ...settings.profile,
                            name: formData.get('name') as string,
                            phone: formData.get('phone') as string,
                          }
                        });
                        alert('Profile saved successfully!');
                      }}>
                        <div className="flex items-center gap-6">
                          <div className="w-20 h-20 bg-natural-bg rounded-2xl border-2 border-dashed border-natural-line flex items-center justify-center relative group cursor-pointer overflow-hidden">
                            {settings.profile.avatar ? (
                              <img src={settings.profile.avatar} alt="Profile" className="w-full h-full object-cover" />
                            ) : (
                              <PlusSquare className="w-6 h-6 text-natural-stone group-hover:text-natural-sage transition-colors" />
                            )}
                          </div>
                          <div>
                            <h3 className="text-sm font-bold text-natural-ink italic font-serif">Operator Profile</h3>
                            <p className="text-[10px] text-natural-stone uppercase tracking-widest mt-1">Authorized Entry</p>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-6">
                          <div className="space-y-2">
                            <label className="text-[10px] font-bold uppercase tracking-widest text-natural-stone ml-1">Full Name</label>
                            <input name="name" type="text" defaultValue={settings.profile.name || user?.displayName || ''} className="w-full px-5 py-3 bg-natural-bg/30 border border-natural-line rounded-2xl text-sm font-medium focus:ring-4 focus:ring-natural-sage/10 focus:border-natural-sage outline-none transition-all" />
                          </div>
                          <div className="space-y-2">
                            <label className="text-[10px] font-bold uppercase tracking-widest text-natural-stone ml-1">Contact Phone</label>
                            <input name="phone" type="tel" defaultValue={settings.profile.phone} placeholder="+254 --- --- ---" className="w-full px-5 py-3 bg-natural-bg/30 border border-natural-line rounded-2xl text-sm font-medium focus:ring-4 focus:ring-natural-sage/10 focus:border-natural-sage outline-none transition-all" />
                          </div>
                        </div>

                        <div className="space-y-2">
                          <label className="text-[10px] font-bold uppercase tracking-widest text-natural-stone ml-1">Registered Email</label>
                          <input type="email" value={user?.email || ''} disabled className="w-full px-5 py-3 bg-natural-bg border border-natural-line rounded-2xl text-sm font-medium text-natural-stone cursor-not-allowed opacity-60" />
                        </div>

                        <button type="submit" className="w-full py-4 bg-natural-sage text-white rounded-full font-bold text-[10px] uppercase tracking-widest hover:bg-natural-primary transition-all shadow-lg">
                          Save Terminal Identity
                        </button>
                      </form>
                    </div>

                    <div className="bg-white border border-natural-line rounded-[32px] p-10 shadow-sm space-y-8">
                      <h3 className="text-[10px] font-bold uppercase tracking-widest text-natural-stone">Global Alerts</h3>
                      <div className="space-y-4">
                        {[
                          { id: 'email', label: 'Email Reports', desc: 'Summary of daily stock movements' },
                          { id: 'push', label: 'Push Notifications', desc: 'Critical low stock alerts in real-time' },
                          { id: 'sound', label: 'Auditory Feedback', desc: 'System sounds for successful actions' }
                        ].map((item) => (
                          <div key={item.id} className="flex items-center justify-between p-5 bg-natural-bg/30 rounded-2xl border border-natural-line/40">
                            <div>
                              <p className="text-sm font-bold text-natural-ink">{item.label}</p>
                              <p className="text-[11px] text-natural-stone italic mt-1">{item.desc}</p>
                            </div>
                            <button 
                              onClick={() => syncSettings({
                                ...settings,
                                notifications: { ...settings.notifications, [item.id]: !settings.notifications[item.id as keyof typeof settings.notifications] }
                              })}
                              className={`w-12 h-6 rounded-full flex items-center px-1 transition-colors ${settings.notifications[item.id as keyof typeof settings.notifications] ? 'bg-natural-sage' : 'bg-natural-line'}`}
                            >
                              <div className={`w-4 h-4 bg-white rounded-full shadow-sm transition-transform ${settings.notifications[item.id as keyof typeof settings.notifications] ? 'translate-x-6' : 'translate-x-0'}`}></div>
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="col-span-12 lg:col-span-5 space-y-10">
                    <div className="bg-white border border-natural-line rounded-[32px] p-10 shadow-sm space-y-8">
                      <h3 className="text-[10px] font-bold uppercase tracking-widest text-natural-stone">Aesthetic & Layout</h3>
                      <div className="space-y-4">
                        <div className="flex flex-col gap-3">
                           <label className="text-[10px] font-bold uppercase tracking-widest text-natural-stone ml-1">Terminal Appearance</label>
                           <div className="grid grid-cols-2 gap-3">
                              <button onClick={() => syncSettings(({ ...settings, theme: 'light' }))} className={`py-3 rounded-2xl text-[10px] font-bold uppercase tracking-widest transition-all ${settings.theme === 'light' ? 'bg-natural-primary text-white shadow-md' : 'bg-natural-bg border border-natural-line text-natural-stone hover:border-natural-sage'}`}>Light Mode</button>
                              <button onClick={() => syncSettings(({ ...settings, theme: 'dark' }))} className={`py-3 rounded-2xl text-[10px] font-bold uppercase tracking-widest transition-all ${settings.theme === 'dark' ? 'bg-black text-white shadow-md' : 'bg-natural-bg border border-natural-line text-natural-stone hover:border-natural-sage'}`}>Dark Mode</button>
                           </div>
                        </div>
                        <div className="flex flex-col gap-3 pt-4 border-t border-natural-line/40">
                           <label className="text-[10px] font-bold uppercase tracking-widest text-natural-stone ml-1">Items per page</label>
                           <div className="flex gap-2">
                             {[10, 25, 50, 100].map(val => (
                               <button key={val} onClick={() => syncSettings(({ ...settings, display: { ...settings.display, itemsPerPage: val as any } }))} className={`flex-1 py-2 rounded-xl text-[10px] font-mono transition-all ${settings.display.itemsPerPage === val ? 'bg-natural-sage text-white' : 'bg-natural-bg text-natural-stone border border-natural-line'}`}>{val}</button>
                             ))}
                           </div>
                        </div>
                      </div>
                    </div>

                    <div className="bg-white border border-natural-line rounded-[32px] p-10 shadow-sm space-y-6">
                      <h3 className="text-[10px] font-bold uppercase tracking-widest text-natural-stone">Access Security</h3>
                      <button onClick={() => setShowPasswordModal(true)} className="w-full py-4 border border-blue-600/20 text-blue-600 bg-blue-50/30 rounded-full font-bold text-[10px] uppercase tracking-widest hover:bg-blue-600 hover:text-white transition-all flex items-center justify-center gap-2">Change Master Password</button>
                    </div>

                    <div className="bg-white border border-natural-line rounded-[32px] p-10 shadow-sm space-y-6">
                      <h3 className="text-[10px] font-bold uppercase tracking-widest text-natural-stone">Catalog Sovereignty</h3>
                      <div className="grid grid-cols-1 gap-4">
                         <button onClick={() => {
                           const data = JSON.stringify(parts, null, 2);
                           const blob = new Blob([data], { type: 'application/json' });
                           const url = URL.createObjectURL(blob);
                           const a = document.createElement('a');
                           a.href = url; a.download = `printex_export.json`; a.click();
                         }} className="py-4 bg-green-600 text-white rounded-2xl font-bold text-[10px] uppercase tracking-widest hover:bg-green-700 transition-all shadow-md flex items-center justify-center gap-2">Export JSON Backup</button>
                      </div>
                      <button onClick={() => setShowResetConfirm(true)} className="w-full py-4 bg-natural-clay text-white rounded-2xl font-bold text-[10px] uppercase tracking-widest hover:bg-red-700 transition-all shadow-md mt-2">Reset Catalog (IRREVERSIBLE)</button>
                    </div>
                  </div>
                </div>

                <div className="pt-10 border-t border-natural-line flex items-center justify-between">
                  <button onClick={() => handleLogout()} className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-natural-clay hover:opacity-70 transition-all">
                    <LogOut className="w-4 h-4" /> Deauthorize Session
                  </button>
                </div>
            </div>
          )}
        </main>
      </div>

      <AnimatePresence>
        {invoiceModal && (
          <>
            <motion.div 
               initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
               onClick={() => setInvoiceModal(null)}
               className="fixed inset-0 bg-natural-primary/20 backdrop-blur-md z-[70]"
            />
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }}
              className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-md bg-white shadow-2xl z-[80] rounded-[32px] border border-natural-line p-10 overflow-hidden"
            >
              <div className="flex justify-between items-center mb-6">
                <div>
                  <h2 className="text-2xl font-serif italic text-natural-primary">Generate {invoiceModal.type}</h2>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-natural-stone">Configure document details</p>
                </div>
                <button onClick={() => setInvoiceModal(null)} className="p-2 hover:bg-natural-bg rounded-full transition-colors">
                  <XCircle className="w-6 h-6 text-natural-stone" />
                </button>
              </div>

              <form onSubmit={(e) => {
                e.preventDefault();
                if (invoiceModal.partsToProcess) {
                  if (invoiceModal.type === 'Invoice' || invoiceModal.type === 'Dispatch Note') {
                    invoiceModal.partsToProcess.forEach(p => {
                       handleUpdatePartQuantity(p.partNumber, -p.quantity, 'Dispatch', `Document ${invoiceModal.type} generated for ${invoiceCompany || 'Unknown'}`);
                    });
                  }
                  generateBulkPDF(invoiceModal.partsToProcess, invoiceModal.type, { name: invoiceCompany, refNo: customRefNo }, isPrintingMode);
                }
                setInvoiceModal(null);
                setInvoiceCompany('');
                setCustomRefNo('');
                setIsPrintingMode(false);
                setSelectedPartIds([]);
              }}>
                  <div className="space-y-4 mb-4">
                    <label className="text-[10px] font-bold uppercase tracking-widest text-natural-stone ml-1">Destination Company / Recipient</label>
                    <input 
                      type="text" 
                      required
                      value={invoiceCompany}
                      onChange={(e) => setInvoiceCompany(e.target.value)}
                      placeholder="e.g. Acme Printing Ltd" 
                      className="w-full px-5 py-4 bg-natural-bg/30 border border-natural-line rounded-2xl text-sm font-semibold focus:ring-4 focus:ring-natural-sage/10 focus:border-natural-sage outline-none"
                    />
                  </div>
                  
                  <div className="space-y-4 mb-4">
                    <label className="text-[10px] font-bold uppercase tracking-widest text-natural-stone ml-1">Custom Reference No (Optional)</label>
                    <input 
                      type="text" 
                      value={customRefNo}
                      onChange={(e) => setCustomRefNo(e.target.value)}
                      placeholder="e.g. PO-78923" 
                      className="w-full px-5 py-4 bg-natural-bg/30 border border-natural-line rounded-2xl text-sm font-semibold focus:ring-4 focus:ring-natural-sage/10 focus:border-natural-sage outline-none"
                    />
                  </div>
                  {(invoiceModal.type === 'Invoice' || invoiceModal.type === 'Dispatch Note') && (
                    <div className="mb-8 p-4 bg-natural-clay/10 border border-natural-clay/20 rounded-xl flex gap-3 text-natural-clay items-start text-xs font-medium">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <p>Generating a {invoiceModal.type} will automatically deduct these items from global stock.</p>
                    </div>
                  )}

                <div className="grid grid-cols-2 gap-4">
                  <button 
                    type="submit" 
                    onClick={() => setIsPrintingMode(true)}
                    className="py-4 bg-natural-primary text-white rounded-full font-bold text-[10px] uppercase tracking-widest hover:bg-natural-sage transition-all shadow-md flex justify-center items-center gap-2"
                  >
                    <Printer className="w-4 h-4" /> Print
                  </button>
                  <button 
                    type="submit" 
                    onClick={() => setIsPrintingMode(false)}
                    className="py-4 bg-natural-ink text-white rounded-full font-bold text-[10px] uppercase tracking-widest hover:bg-natural-primary transition-all shadow-md flex justify-center items-center gap-2"
                  >
                    <FileDown className="w-4 h-4" /> Save PDF
                  </button>
                </div>
              </form>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showPaymentInfo && (
          <>
            <motion.div 
               initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
               onClick={() => setShowPaymentInfo(false)}
               className="fixed inset-0 bg-natural-primary/20 backdrop-blur-md z-[70]"
            />
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }}
              className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-lg bg-white shadow-2xl z-[80] rounded-[32px] border border-natural-line p-10 overflow-hidden"
            >
              <div className="flex justify-between items-center mb-6">
                <div>
                  <h2 className="text-2xl font-serif italic text-natural-primary">Payment Accounts</h2>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-natural-stone">Printex Engineers Ltd</p>
                </div>
                <button onClick={() => setShowPaymentInfo(false)} className="p-2 hover:bg-natural-bg rounded-full transition-colors">
                  <XCircle className="w-6 h-6 text-natural-stone" />
                </button>
              </div>

              <div className="space-y-6">
                <div className="bg-natural-bg/50 p-6 rounded-2xl border border-natural-line">
                  <h3 className="text-xs font-bold uppercase tracking-widest text-natural-primary mb-4 flex items-center gap-2">
                    <Info className="w-4 h-4" /> Bank Details
                  </h3>
                  <div className="space-y-3 font-mono text-[11px] text-natural-ink">
                    <div className="flex justify-between border-b border-natural-line/30 pb-1"><span>Bank:</span> <span className="font-bold">{PAYMENT_INFO.bank}</span></div>
                    <div className="flex justify-between border-b border-natural-line/30 pb-1"><span>Branch:</span> <span>{PAYMENT_INFO.branch} ({PAYMENT_INFO.branchCode})</span></div>
                    <div className="flex justify-between border-b border-natural-line/30 pb-1"><span>Account Name:</span> <span className="font-bold">{PAYMENT_INFO.payableTo}</span></div>
                    <div className="flex justify-between border-b border-natural-line/30 pb-1"><span>Account No:</span> <span className="font-bold text-natural-primary">{PAYMENT_INFO.accountNo}</span></div>
                    <div className="flex justify-between border-b border-natural-line/30 pb-1"><span>SWIFT Code:</span> <span>{PAYMENT_INFO.swiftCode}</span></div>
                    <div className="flex justify-between"><span>PIN No:</span> <span>{PAYMENT_INFO.pinNo}</span></div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="bg-natural-sage/5 p-5 rounded-2xl border border-natural-sage/20">
                    <h4 className="text-[10px] font-bold uppercase tracking-widest text-natural-sage mb-2">Paybill</h4>
                    <div className="font-mono text-lg font-bold text-natural-sage">{PAYMENT_INFO.paybill}</div>
                    <div className="text-[9px] text-natural-stone mt-1">Acc: {PAYMENT_INFO.paybillAccount}</div>
                  </div>
                  <div className="bg-natural-clay/5 p-5 rounded-2xl border border-natural-clay/20">
                    <h4 className="text-[10px] font-bold uppercase tracking-widest text-natural-clay mb-2">Till Number</h4>
                    <div className="font-mono text-lg font-bold text-natural-clay">{PAYMENT_INFO.tillNumber}</div>
                    <div className="text-[9px] text-natural-stone mt-1">Printex Engineers Ltd</div>
                  </div>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {selectedPartForHistory && (
          <>
            <motion.div 
               initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
               onClick={() => setSelectedPartForHistory(null)}
               className="fixed inset-0 bg-natural-primary/20 backdrop-blur-md z-[70]"
            />
            <motion.div 
              initial={{ x: '100%', opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: '100%', opacity: 0 }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              className="fixed right-0 top-0 h-full w-full max-w-md bg-white shadow-2xl z-[80] border-l border-natural-line p-10 overflow-y-auto"
            >
              <div className="flex justify-between items-center mb-6">
                <div>
                  <h2 className="text-2xl font-serif italic text-natural-primary">Asset History</h2>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-natural-stone mt-1">{selectedPartForHistory.partNumber}</p>
                </div>
                <button onClick={() => setSelectedPartForHistory(null)} className="p-2 hover:bg-natural-bg rounded-full transition-colors">
                  <XCircle className="w-6 h-6 text-natural-stone" />
                </button>
              </div>

              <div className="mb-8">
                 <div className="w-full h-48 bg-natural-bg/50 border border-natural-line rounded-2xl mb-4 overflow-hidden relative group">
                    {selectedPartForHistory.image ? (
                      <PartImage 
                        src={selectedPartForHistory.image} 
                        alt={selectedPartForHistory.partNumber} 
                        className="w-full h-full object-cover" 
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center text-natural-stone gap-2">
                         <Package className="w-8 h-8 opacity-50" />
                         <span className="text-xs italic">No image available</span>
                      </div>
                    )}
                    <label className="absolute inset-0 bg-natural-primary/60 text-white opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center cursor-pointer backdrop-blur-sm">
                       <span className="text-[10px] font-bold uppercase tracking-widest flex items-center gap-2">
                         <PlusSquare className="w-4 h-4" /> Update Photo
                       </span>
                       <input 
                         type="file" 
                         accept="image/*" 
                         className="hidden" 
                         onChange={(e) => {
                           handleImageUpload(e, (dataUrl) => {
                             const newPart = { ...selectedPartForHistory, image: dataUrl as string };
                             setSelectedPartForHistory(newPart);
                             syncParts(parts.map(p => p.id === newPart.id ? newPart : p));
                           });
                         }} 
                       />
                    </label>
                 </div>
                 
                 <div className="p-6 bg-natural-sidebar/30 rounded-2xl border border-natural-line">
                   <div className="text-[10px] font-bold uppercase tracking-widest text-natural-stone mb-1">Current Stock</div>
                   <div className="text-3xl font-serif italic text-natural-primary">{selectedPartForHistory.quantity} Units</div>
                <div className="flex items-center gap-2 mt-2">
                  <span className={`w-2 h-2 rounded-full ${selectedPartForHistory.status === 'In Stock' ? 'bg-natural-sage' : 'bg-natural-clay'}`}></span>
                  <span className="text-[10px] font-bold uppercase tracking-widest text-natural-ink">{selectedPartForHistory.status}</span>
                </div>
               </div>
              </div>

              <div className="space-y-8 relative before:absolute before:left-[11px] before:top-2 before:bottom-2 before:w-[1px] before:bg-natural-line">
                {selectedPartForHistory.history.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).map((entry) => (
                  <div key={entry.id} className="relative pl-10">
                    <div className="absolute left-0 top-0 w-6 h-6 rounded-full bg-white border border-natural-line flex items-center justify-center z-10">
                      <Clock className="w-3 h-3 text-natural-stone" />
                    </div>
                    <div className="flex justify-between items-start mb-1">
                      <span className={`text-[10px] font-bold uppercase tracking-widest ${
                        entry.action === 'Restock' ? 'text-natural-sage' :
                        entry.action === 'Dispatch' ? 'text-natural-clay' :
                        'text-natural-primary'
                      }`}>
                        {entry.action}
                      </span>
                      <span className="text-[9px] font-mono text-natural-stone">{new Date(entry.date).toLocaleDateString()}</span>
                    </div>
                    <div className="text-sm font-bold text-natural-ink">
                      {entry.action === 'Restock' || entry.action === 'Dispatch' ? (entry.action === 'Restock' ? '+' : '-') : ''}
                      {entry.quantity} Units
                    </div>
                    <p className="text-xs text-natural-stone mt-1 italic">{entry.note}</p>
                    <div className="text-[9px] font-bold uppercase tracking-widest text-natural-stone/60 mt-2 flex items-center gap-1">
                      <UserIcon className="w-2 h-2" /> {entry.user}
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-12 p-8 border-t border-natural-line">
                 <button 
                  onClick={() => {
                    // Logic to add adjustment could go here
                    alert('Stock adjustment interface would open here');
                  }}
                  className="w-full py-4 bg-natural-primary text-white font-bold rounded-full hover:bg-natural-sage transition-all text-[10px] uppercase tracking-widest shadow-lg"
                 >
                   Manually Adjust Stock
                 </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showResetConfirm && (
          <>
            <motion.div 
               initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
               onClick={() => setShowResetConfirm(false)}
               className="fixed inset-0 bg-natural-primary/40 backdrop-blur-md z-[100]"
            />
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }}
              className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-md bg-white shadow-2xl z-[110] rounded-[32px] border border-natural-line p-10 text-center"
            >
              <div className="w-20 h-20 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-6">
                <AlertTriangle className="w-10 h-10 text-red-600" />
              </div>
              <h2 className="text-2xl font-serif italic text-natural-primary mb-4">Wipe Catalog?</h2>
              <p className="text-sm text-natural-stone mb-8 italic">This will delete all 116 records and reset the system to factory defaults. This action cannot be undone.</p>
              <div className="flex gap-4">
                <button onClick={() => setShowResetConfirm(false)} className="flex-1 py-4 border border-natural-line rounded-full font-bold text-[10px] uppercase tracking-widest text-natural-stone hover:bg-natural-bg transition-all">
                  Maintain Data
                </button>
                <button 
                  onClick={() => {
                    localStorage.removeItem('printex_parts');
                    window.location.reload();
                  }}
                  className="flex-1 py-4 bg-red-600 text-white rounded-full font-bold text-[10px] uppercase tracking-widest hover:bg-red-700 transition-all shadow-lg"
                >
                  Yes, Purge
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showPasswordModal && (
          <>
            <motion.div 
               initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
               onClick={() => setShowPasswordModal(false)}
               className="fixed inset-0 bg-natural-primary/40 backdrop-blur-md z-[100]"
            />
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }}
              className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-md bg-white shadow-2xl z-[110] rounded-[32px] border border-natural-line p-10"
            >
              <div className="flex justify-between items-center mb-8">
                <h2 className="text-2xl font-serif italic text-natural-primary">Security Update</h2>
                <button onClick={() => setShowPasswordModal(false)} className="p-2 hover:bg-natural-bg rounded-full">
                  <XCircle className="w-6 h-6 text-natural-stone" />
                </button>
              </div>
              <form className="space-y-6" onSubmit={(e) => {
                e.preventDefault();
                alert('Master password updated. Ensure this is shared only with authorized personnel.');
                setShowPasswordModal(false);
              }}>
                <div className="space-y-2">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-natural-stone ml-1">Current Master Code</label>
                  <input type="password" required className="w-full px-5 py-4 bg-natural-bg/30 border border-natural-line rounded-2xl text-sm font-bold focus:ring-4 focus:ring-blue-600/10 focus:border-blue-600 outline-none" />
                </div>
                <div className="space-y-2">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-natural-stone ml-1">New Secure Password</label>
                  <input type="password" required className="w-full px-5 py-4 bg-natural-bg/30 border border-natural-line rounded-2xl text-sm font-bold focus:ring-4 focus:ring-blue-600/10 focus:border-blue-600 outline-none" />
                </div>
                <div className="space-y-2">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-natural-stone ml-1">Confirm New Code</label>
                  <input type="password" required className="w-full px-5 py-4 bg-natural-bg/30 border border-natural-line rounded-2xl text-sm font-bold focus:ring-4 focus:ring-blue-600/10 focus:border-blue-600 outline-none" />
                </div>
                <button type="submit" className="w-full py-4 bg-blue-600 text-white rounded-full font-bold text-[10px] uppercase tracking-widest hover:bg-blue-700 transition-all shadow-lg mt-4">
                  Authorize Password Change
                </button>
              </form>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {invoiceUploadModal.isOpen && (
          <>
            <motion.div 
               initial={{ opacity: 0 }}
               animate={{ opacity: 1 }}
               exit={{ opacity: 0 }}
               onClick={() => !invoiceUploadModal.isParsing && setInvoiceUploadModal(prev => ({ ...prev, isOpen: false }))}
               className="fixed inset-0 bg-natural-primary/30 backdrop-blur-sm z-[150]"
            />
            <motion.div 
              initial={{ scale: 0.95, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 20 }}
              className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-4xl max-h-[90vh] bg-white shadow-2xl z-[160] rounded-[40px] border border-natural-line flex flex-col overflow-hidden"
            >
              <InvoiceImportModal 
                isParsing={invoiceUploadModal.isParsing}
                error={invoiceUploadModal.error}
                data={invoiceUploadModal.extractedData}
                onClose={() => setInvoiceUploadModal(prev => ({ ...prev, isOpen: false }))}
                onConfirm={handleConfirmInvoiceImport}
                onUpdateItem={updateInvoiceMatchField}
                onToggleConfirm={toggleInvoiceItemConfirmation}
              />
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* AI Assistant Sidebar (Drawer) */}
      <AnimatePresence>
        {isAiOpen && (
          <>
            <motion.div 
               initial={{ opacity: 0 }}
               animate={{ opacity: 1 }}
               exit={{ opacity: 0 }}
               onClick={() => setIsAiOpen(false)}
               className="fixed inset-0 bg-natural-primary/20 backdrop-blur-md z-[50]"
            />
            <motion.div 
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              className="fixed right-0 top-0 h-full w-[450px] bg-white shadow-2xl z-[60] border-l border-natural-line flex flex-col"
            >
              <AiAssistant 
                userName={settings.profile.name || user?.displayName || 'Operator'}
                userEmail={user?.email || 'N/A'}
                onClose={() => setIsAiOpen(false)} 
                partsData={parts} 
                onUpdateInventory={handleUpdatePartQuantity} 
                getPartImage={getPartImage}
                onCreateOrder={handleCreateOrder}
                onRegisterPart={handleRegisterPartFromAI}
              />
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}

// --- Invoice Import Logic ---

function InvoiceImportModal({ 
  onClose, 
  data, 
  isParsing, 
  error, 
  onConfirm, 
  onUpdateItem,
  onToggleConfirm
}: { 
  onClose: () => void, 
  data: any, 
  isParsing: boolean, 
  error: string | null, 
  onConfirm: () => void,
  onUpdateItem: (index: number, field: string, value: any) => void,
  onToggleConfirm: (index: number) => void
}) {
  if (isParsing) {
    return (
      <div className="p-20 text-center space-y-6">
        <div className="relative w-24 h-24 mx-auto">
          <motion.div 
            animate={{ rotate: 360 }}
            transition={{ repeat: Infinity, duration: 2, ease: "linear" }}
            className="absolute inset-0 rounded-full border-4 border-natural-sage/20 border-t-natural-sage"
          />
          <div className="absolute inset-0 flex items-center justify-center">
            <FileUp className="w-8 h-8 text-natural-sage animate-bounce" />
          </div>
        </div>
        <h2 className="text-2xl font-serif italic text-natural-primary">Parsing Document Structure</h2>
        <p className="text-sm text-natural-stone italic">Identifying parts, quantities, and transaction context via local OCR...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-20 text-center space-y-6">
        <div className="w-20 h-20 bg-red-100 rounded-full flex items-center justify-center mx-auto">
          <AlertTriangle className="w-10 h-10 text-red-600" />
        </div>
        <h2 className="text-2xl font-serif italic text-natural-primary">Analysis Error</h2>
        <p className="text-sm text-red-600 font-bold">{error}</p>
        <button onClick={onClose} className="px-8 py-3 bg-natural-primary text-white rounded-full font-bold uppercase tracking-widest text-[10px]">Close</button>
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="flex flex-col h-full">
      <div className="px-10 py-8 border-b border-natural-line flex justify-between items-center bg-natural-sidebar/30">
        <div className="flex items-center gap-4">
          <div className="p-3 bg-natural-sage text-white rounded-2xl shadow-lg">
             <FileUp className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-2xl font-serif italic text-natural-primary">Invoice Import Review</h2>
            <div className="flex items-center gap-3 mt-1">
              <span className={`text-[9px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-full ${
                data.type === 'PURCHASE' ? 'bg-green-100 text-green-700' : 'bg-orange-100 text-orange-700'
              }`}>
                {data.type} detected
              </span>
              <span className="text-[9px] font-bold text-natural-stone uppercase tracking-widest opacity-60">
                Found {data.items.length} items
              </span>
              {data.aiEnhanced ? (
                <span className="flex items-center gap-1 text-[9px] font-bold text-natural-sage uppercase tracking-widest">
                  <Sparkles className="w-2.5 h-2.5" /> AI Enhanced
                </span>
              ) : (
                <span className="text-[9px] font-bold text-natural-clay uppercase tracking-widest bg-natural-clay/10 px-2 py-0.5 rounded-full">
                   Local Processing (AI Unavailable)
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button 
            onClick={onClose}
            className="px-6 py-3 border border-natural-line rounded-full font-bold text-[10px] uppercase tracking-widest text-natural-stone hover:bg-natural-bg transition-all"
          >
            Cancel
          </button>
          <button 
            onClick={onConfirm}
            className="px-8 py-3 bg-natural-sage text-white rounded-full font-bold text-[10px] uppercase tracking-widest hover:bg-natural-primary transition-all shadow-lg flex items-center gap-2"
          >
            Confirm & Update Stock
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-10 bg-natural-bg/20">
         <div className="bg-white border border-natural-line rounded-[32px] overflow-hidden shadow-sm">
            <table className="w-full text-left">
              <thead>
                <tr className="bg-natural-sidebar/30 border-b border-natural-line">
                  <th className="px-8 py-5 text-[10px] font-bold text-natural-stone uppercase tracking-widest w-12">Match</th>
                  <th className="px-8 py-5 text-[10px] font-bold text-natural-stone uppercase tracking-widest">Description / Part Number</th>
                  <th className="px-8 py-5 text-[10px] font-bold text-natural-stone uppercase tracking-widest text-right">Qty</th>
                  <th className="px-8 py-5 text-[10px] font-bold text-natural-stone uppercase tracking-widest">Inventory Match</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-natural-line">
                {data.items.map((item: any, idx: number) => (
                  <tr key={idx} className={item.confirmed ? 'bg-white' : 'bg-natural-bg/10 opacity-50'}>
                    <td className="px-8 py-6">
                      <input 
                        type="checkbox" 
                        checked={item.confirmed}
                        onChange={() => onToggleConfirm(idx)}
                        className="w-4 h-4 rounded border-natural-line text-natural-sage focus:ring-natural-sage cursor-pointer"
                      />
                    </td>
                    <td className="px-8 py-6">
                       <div className="space-y-3">
                         <div className="flex gap-2">
                           <input 
                             type="text" 
                             placeholder="Description"
                             value={item.editedName}
                             onChange={(e) => onUpdateItem(idx, 'editedName', e.target.value)}
                             className="flex-1 bg-natural-bg/30 border border-natural-line rounded-xl px-4 py-2 text-sm font-bold focus:ring-2 focus:ring-natural-sage outline-none"
                           />
                           <input 
                             type="text" 
                             placeholder="Category"
                             value={item.category}
                             onChange={(e) => onUpdateItem(idx, 'category', e.target.value)}
                             className="w-32 bg-natural-bg/30 border border-natural-line rounded-xl px-4 py-2 text-[10px] font-bold text-natural-stone uppercase focus:ring-2 focus:ring-natural-sage outline-none"
                           />
                         </div>
                         <div className="flex gap-2">
                           <input 
                             type="text" 
                             placeholder="Part Number"
                             value={item.editedPartNumber}
                             onChange={(e) => onUpdateItem(idx, 'editedPartNumber', e.target.value)}
                             className="flex-1 bg-natural-bg/30 border border-natural-line rounded-xl px-4 py-2 text-[10px] font-mono text-natural-stone uppercase focus:ring-2 focus:ring-natural-sage outline-none"
                           />
                           <input 
                             type="text" 
                             placeholder="Warehouse"
                             value={item.warehouse}
                             onChange={(e) => onUpdateItem(idx, 'warehouse', e.target.value)}
                             className="w-32 bg-natural-bg/30 border border-natural-line rounded-xl px-4 py-2 text-[10px] font-bold text-natural-stone uppercase focus:ring-2 focus:ring-natural-sage outline-none"
                           />
                         </div>
                       </div>
                    </td>
                    <td className="px-8 py-6 text-right">
                       <input 
                         type="number" 
                         value={item.editedQuantity}
                         onChange={(e) => onUpdateItem(idx, 'editedQuantity', parseInt(e.target.value) || 0)}
                         className="w-20 bg-natural-bg/30 border border-natural-line rounded-xl px-4 py-2 text-sm font-bold text-right focus:ring-2 focus:ring-natural-sage outline-none"
                       />
                    </td>
                    <td className="px-8 py-6">
                       {item.match ? (
                         <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded bg-natural-sage/10 flex items-center justify-center">
                               <Package className="w-5 h-5 text-natural-sage" />
                            </div>
                            <div>
                               <p className="text-xs font-bold text-natural-ink">{item.match.description}</p>
                               <p className="text-[10px] font-mono text-natural-stone uppercase">Stock: {item.match.quantity}</p>
                            </div>
                         </div>
                       ) : (
                         <div className="flex items-center gap-2 text-natural-clay italic">
                            <PlusSquare className="w-4 h-4" />
                            <span className="text-[10px] font-bold uppercase tracking-widest">New Part Proposed</span>
                         </div>
                       )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
         </div>

         <div className="mt-8 bg-natural-sidebar/30 p-8 rounded-[32px] border border-natural-line border-dashed">
            <h4 className="text-[10px] font-bold uppercase tracking-widest text-natural-stone mb-4 flex items-center gap-2">
               <Zap className="w-3 h-3" /> Raw Extraction Context
            </h4>
            <div className="text-xs font-mono text-natural-ink/60 whitespace-pre-wrap max-h-60 overflow-y-auto leading-relaxed">
               {data.rawText}
            </div>
         </div>
      </div>
    </div>
  );
}

// --- AI Assistant Logic ---

function AiAssistant({ onClose, partsData, onUpdateInventory, userName, userEmail, onCreateOrder, onRegisterPart, getPartImage }: { onClose: () => void, partsData: Part[], onUpdateInventory: (partNum: string, delta: number, action: 'Dispatch' | 'Restock', note?: string) => void, userName: string, userEmail: string, onCreateOrder: (partNumber: string, quantity: number, customerName: string) => any, onRegisterPart: (partData: Partial<Part>) => Part, getPartImage: (part: Part) => string }) {
  const [isAiAvailable, setIsAiAvailable] = useState(true);
  const [messages, setMessages] = useState<{ role: 'user' | 'assistant', content: string, fileData?: string }[]>([
    { role: 'assistant', content: `Hello ${userName}, I'm Printex, your inventory assistant. Running in full local mode (AI optional). How can I help you today?` }
  ]);
  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [selectedFile, setSelectedFile] = useState<{ name: string, data: string, type: string } | null>(null);

  const handleFileSelection = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    const reader = new FileReader();
    reader.onload = (event) => {
      const base64 = event.target?.result as string;
      setSelectedFile({
        name: file.name,
        data: base64.split(',')[1],
        type: file.type
      });
    };
    reader.readAsDataURL(file);
  };

  const sendMessage = async () => {
    if (!input.trim() && !selectedFile) return;
    
    const userMsg = input;
    const fileToUpload = selectedFile;
    
    const userMessageObj = { role: 'user' as const, content: userMsg || `Sent a file: ${fileToUpload?.name}` };
    const currentMessages = [...messages, userMessageObj];
    
    setMessages(prev => [...prev, userMessageObj]);
    setInput('');
    setSelectedFile(null);
    setIsTyping(true);

    try {
      // 1. ATTEMPT WEB SEARCH (IF DIRECTLY REQUESTED)
      const lowerInput = userMsg.toLowerCase();
      if (lowerInput.includes('online search') || lowerInput.includes('web search') || lowerInput.includes('search internet')) {
         const query = lowerInput.replace(/online|web|search|internet|for/g, '').trim();
         const results = await fetch(`/api/web-search?q=${encodeURIComponent(query)}`).then(r => r.json());
         
         if (results && !results.error && results.length > 0) {
            let resText = `I've performed a global web search for "${query}". Here are the findings:\n\n`;
            results.forEach((r: any) => {
               resText += `- **${r.title}**\n  ${r.snippet}\n  [Link](${r.link})\n\n`;
            });
            setMessages(prev => [...prev, { role: 'assistant', content: resText }]);
            setIsTyping(false);
            return;
         }
      }

      // 2. ATTEMPT GEMINI AI
      if (isAiReady) {
        const geminiHistory = currentMessages.map(m => ({
          role: (m.role === 'user' ? 'user' : 'model') as 'user' | 'model',
          parts: [{ text: m.content }]
        }));

        const result = await aiChat(geminiHistory);
        if (result) {
          setIsAiAvailable(true);
          setMessages(prev => [...prev, { role: 'assistant', content: result }]);
          setIsTyping(false);
          return;
        }
      }
      
      setIsAiAvailable(false);

      // 3. FALLBACK TO LOCAL SEARCH ENGINE (STATIC)
      let responseText = "";

      // Logic: Item Search
      if (lowerInput.includes('search') || lowerInput.includes('find') || lowerInput.includes('look for')) {
        const query = lowerInput.replace(/search|find|look|for|item|part/g, '').trim();
        const matches = searchParts(query, partsData);

        if (matches.length > 0) {
          responseText = `I've found ${matches.length} matching inventory items:\n\n`;
          matches.slice(0, 10).forEach(m => {
            responseText += `- **${m.partNumber}**: ${m.description} (Stock: ${m.quantity})\n`;
          });
        } else {
          responseText = `I've scanned the catalog but couldn't find any items matching "${query}".`;
        }
      }
      // Logic: Registration / Add Stock
      else if (lowerInput.includes('add') || lowerInput.includes('register') || lowerInput.includes('new stock')) {
        responseText = "I've detected a request to modify the inventory. My local reasoning engine is ready to assist. Please confirm the Part Number, Category, and Initial Quantity to finalize the registration record.";
      }
      // Logic: Image Generation / Visualization
      else if (lowerInput.includes('show') || lowerInput.includes('generate') || lowerInput.includes('image')) {
        const foundPart = partsData.find(p => lowerInput.includes(p.partNumber.toLowerCase()) || lowerInput.includes(p.description.toLowerCase().split(' ')[0]));
        if (foundPart) {
          responseText = `I've retrieved the localized visualization for **${foundPart.partNumber}**. This high-quality catalog reference was mapped from our local storage.`;
          setMessages(prev => [...prev, { role: 'assistant', content: responseText, fileData: getPartImage(foundPart) }]);
          setIsTyping(false);
          return;
        } else {
          responseText = "I've processed your request for a visual representation. I've mapped a generic architectural placeholder for this component concept.";
          setMessages(prev => [...prev, { role: 'assistant', content: responseText, fileData: '/images/placeholder.jpg' }]);
          setIsTyping(false);
          return;
        }
      }
      // Logic: General Response
      else if (lowerInput.includes('hello') || lowerInput.includes('hi') || lowerInput.includes('who are you')) {
        responseText = `Greetings! I am Printex, your inventory assistant. How can I assist with the catalog today?`;
      }
      else {
        responseText = "I'm ready to assist. You can search the database, register new stock, or visualize parts directly here.";
      }

      setMessages(prev => [...prev, { role: 'assistant', content: responseText }]);
      
    } catch (error: any) {
      console.error("Processing error:", error);
      setMessages(prev => [...prev, { role: 'assistant', content: "*(System Error: Reasoning Engine encountered an unexpected fault)*" }]);
    } finally {
      setIsTyping(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-natural-bg">
      <div className="p-8 border-b border-natural-line flex justify-between items-center bg-natural-sidebar text-natural-primary">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-natural-sage rounded-full flex items-center justify-center">
            <Sparkles className="w-5 h-5 text-white" />
          </div>
          <div>
            <h2 className="text-xl font-serif italic leading-none">Printex Assistant</h2>
            {!isAiAvailable && (
              <p className="text-[9px] uppercase font-bold tracking-widest text-natural-clay mt-1">
                Running in local mode (AI optional)
              </p>
            )}
            {isAiAvailable && (
              <p className="text-[9px] uppercase font-bold tracking-widest text-natural-sage mt-1">
                AI Intelligence Terminal Active
              </p>
            )}
          </div>
        </div>
        <button onClick={onClose} className="p-2 hover:bg-natural-line rounded-full transition-colors text-natural-stone">
          <XCircle className="w-6 h-6" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-8 space-y-8">
        {messages.map((m, i) => (
          <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[85%] p-5 rounded-[24px] text-sm leading-relaxed whitespace-pre-wrap ${
              m.role === 'user' 
                ? 'bg-natural-sage text-white rounded-tr-none shadow-md' 
                : 'bg-white border border-natural-line text-natural-ink shadow-sm rounded-tl-none font-serif italic'
            }`}>
              {m.fileData && (
                <div className="mb-4 rounded-xl overflow-hidden shadow-sm border border-natural-line/50">
                  <img src={m.fileData} alt="Generated Asset" referrerPolicy="no-referrer" className="w-full h-auto object-cover max-h-[300px]" />
                </div>
              )}
              {m.content.split(/(https?:\/\/[^\s]+)/g).map((part, index) => 
                 part.match(/^https?:\/\//) 
                   ? <a key={index} href={part} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline px-1 py-0.5 rounded hover:bg-blue-50 transition-colors font-sans not-italic">{part}</a> 
                   : part
              )}
            </div>
          </div>
        ))}
        {isTyping && (
          <div className="flex justify-start">
            <div className="bg-white border border-natural-line p-4 rounded-[24px] rounded-tl-none shadow-sm flex gap-1">
              <span className="w-1.5 h-1.5 bg-natural-sage/40 rounded-full animate-bounce"></span>
              <span className="w-1.5 h-1.5 bg-natural-sage/60 rounded-full animate-bounce [animation-delay:0.2s]"></span>
              <span className="w-1.5 h-1.5 bg-natural-sage rounded-full animate-bounce [animation-delay:0.4s]"></span>
            </div>
          </div>
        )}
      </div>

      <div className="p-8 border-t border-natural-line bg-white">
        {selectedFile && (
           <div className="mb-4 p-3 bg-natural-bg rounded-xl border border-natural-line flex items-center justify-between group">
              <div className="flex items-center gap-3">
                 <div className="w-8 h-8 bg-natural-sage/10 rounded-lg flex items-center justify-center">
                    {selectedFile.type.includes('image') ? <PlusSquare className="w-4 h-4 text-natural-sage" /> : <FileCheck className="w-4 h-4 text-natural-sage" />}
                 </div>
                 <div className="overflow-hidden">
                    <p className="text-xs font-bold text-natural-ink truncate max-w-[200px]">{selectedFile.name}</p>
                    <p className="text-[10px] text-natural-stone uppercase font-bold tracking-tight">Attachment ready</p>
                 </div>
              </div>
              <button 
                onClick={() => setSelectedFile(null)}
                className="p-1 hover:bg-natural-line rounded-md text-natural-stone transition-colors"
                title="Remove attachment"
              >
                <XCircle className="w-4 h-4" />
              </button>
           </div>
        )}
        <div className="relative">
          <textarea 
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendMessage();
              }
            }}
            placeholder="Type your instruction or drop an invoice..."
            className="w-full bg-natural-bg border border-natural-line rounded-[24px] pl-6 pr-16 py-4 text-sm focus:ring-4 focus:ring-natural-sage/10 focus:border-natural-sage outline-none transition-all resize-none font-medium italic"
          />
          <div className="absolute right-4 bottom-4 flex items-center gap-2">
            <label className="p-2 text-natural-stone hover:text-natural-primary cursor-pointer transition-colors" title="Attach Document/Invoice">
              <Paperclip className="w-4 h-4" />
              <input type="file" className="hidden" accept="image/*,application/pdf" onChange={handleFileSelection} />
            </label>
            <button 
              onClick={sendMessage}
              disabled={(!input.trim() && !selectedFile) || isTyping}
              className="p-2 bg-natural-primary text-white rounded-full hover:bg-natural-sage transition-colors disabled:opacity-50 shadow-md"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="mt-4 flex gap-2 overflow-x-auto pb-2 no-scrollbar">
          {["Register New Stock Arrival", "Analyze Trends", "Draft Quote"].map((text) => (
            <button 
              key={text}
              onClick={() => setInput(text)}
              className="whitespace-nowrap px-4 py-2 bg-natural-bg hover:bg-natural-sidebar text-[10px] font-bold text-natural-stone hover:text-natural-primary uppercase tracking-widest rounded-full border border-natural-line transition-all"
            >
              {text}
            </button>
          ))}
          <div className="flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 bg-green-50 border border-green-100 rounded-full">
             <ShieldCheck className="w-3.5 h-3.5 text-green-600" />
             <span className="text-[9px] font-bold text-green-700 uppercase tracking-tighter">Secure Terminal</span>
          </div>
        </div>
      </div>
    </div>
  );
}
