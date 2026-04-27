#!/bin/bash
cd "$(dirname "$0")"

echo "========================================================"
echo "PRINTEX LOCAL INVENTORY SYSTEM INITIALIZATION"
echo "========================================================"
echo ""
echo "Installing requirements (this may take a moment on the first run)..."
npm install
echo ""
echo "Starting the Local Server..."
npm run dev
