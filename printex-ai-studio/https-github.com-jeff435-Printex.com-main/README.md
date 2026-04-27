# Printex Inventory Management System

A production-ready industrial inventory system built with React, Express, and Socket.IO.

## Features
- **Core Inventory**: Add, edit, delete, and search parts locally.
- **Real-time Synchronization**: Instant updates across all devices using Socket.IO.
- **Local Domain Support**: Configured to run at `http://printex.com` (requires local hosts mapping).
- **AI Enhancement**: Optional Gemini AI integration for invoice parsing and data cleaning.
- **Web Search**: Optional SerpAPI integration for finding part details online.
- **Invoice Processing**: Extract data from PDF invoices using local regex fallback or AI.
- **Responsive Design**: Fully mobile-compatible and PWA-ready.

## Tech Stack
- **Frontend**: React, Tailwind CSS, Lucide icons.
- **Backend**: Node.js, Express, SQLite (local storage).
- **Communication**: Socket.IO for real-time events.
- **AI/API**: Google Gemini, SerpAPI.

## Local Development
1. Clone the repository.
2. Install dependencies: `npm install`
3. Set up environment variables in `.env` (see `.env.example`).
4. Start the server: `npm run dev`
5. Visit `http://localhost:3000` or map `printex.com` to `127.0.0.1` in your hosts file.
