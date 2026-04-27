# Printex Global Sync Setup

This application is now equipped with **Real-time Global Synchronization** and **Public Tunneling** capabilities.

## 🚀 How to Start the System

### 1. In AI Studio (Cloud Preview)
The system is automatically running. You can access it via the **Shared App URL** provided in the platform. Every change you make will sync across all open browser tabs globally.

### 2. Local Deployment (Any Network)
If you download this project and want to run it on your own machine so it's accessible from any phone (even on mobile data):

1. **Install Dependencies**:
   ```bash
   npm install
   ```

2. **Configure Ngrok** (Optional but recommended for public access):
   - Sign up at [ngrok.com](https://ngrok.com)
   - Get your Authtoken from your dashboard.
   - Set the following environment variable or run:
   ```bash
   export ENABLE_NGROK=true
   ```

3. **Start the Server**:
   ```bash
   npm start
   ```
   *Note: If you are running in development mode, use `npm run dev`.*

4. **Public Link**:
   The terminal will print a message like:
   `🌍 PUBLIC URL: https://xxxx-xxxx-xxxx.ngrok-free.app`
   
   **Open this link on any device** (Phone on 4G, Laptop in another city, etc.) to see your inventory and live updates!

## 🔧 Technical details
- **Backend**: Express.js
- **Persistence**: `database.json` (Auto-created on first run)
- **Real-time**: Socket.IO
- **Tunneling**: Ngrok integration built-in
