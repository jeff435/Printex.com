import express from 'express';
import { createServer as createViteServer } from 'vite';
import { Server } from 'socket.io';
import http from 'http';
import fs from 'fs/promises';
import path from 'path';
import multer from 'multer';
import { networkInterfaces } from 'os';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const pdf = require('pdf-parse');

const upload = multer({ storage: multer.memoryStorage() });

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

const DB_FILE = path.join(process.cwd(), 'database.json');

async function ensureDb() {
  try {
    await fs.access(DB_FILE);
  } catch {
    console.log("Database not found, initializing empty DB.");
    await fs.writeFile(DB_FILE, JSON.stringify({
       parts: [],
       settings: null,
       invoices: [],
       drafts: [],
       recentSearches: []
    }, null, 2));
  }
}

function getLocalIp() {
  const nets = networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]!) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return 'localhost';
}

async function startServer() {
  // Global error handlers to prevent crashes
  process.on('uncaughtException', (err) => {
    console.error('CRITICAL: Uncaught Exception:', err);
  });
  
  process.on('unhandledRejection', (reason, promise) => {
    console.error('CRITICAL: Unhandled Rejection at:', promise, 'reason:', reason);
  });

  try {
    await ensureDb();
  } catch (err) {
    console.error('Failed to initialize database, items may not persist:', err);
  }

  // Environment checks
  if (!process.env.GEMINI_API_KEY) {
    console.warn('⚠️  WARNING: GEMINI_API_KEY is missing. AI features will be disabled.');
  } else {
    console.log('✅ AI features initialized (Gemini Available)');
  }

  if (!process.env.SERPAPI_KEY) {
    console.warn('⚠️  WARNING: SERPAPI_KEY is missing. Web search functionality will be disabled.');
  } else {
    console.log('✅ Web search features enabled (SerpAPI Available)');
  }
  
  // Use port 3000 for AI Studio, or allow environment override
  const PORT = process.env.PORT ? parseInt(process.env.PORT) : 3000;

  app.use(express.json({ limit: '50mb' }));

  // Health Check
  app.get('/health', (req, res) => {
    res.status(200).send('OK');
  });

  app.get('/api/health', (req, res) => {
    res.json({ status: 'OK', timestamp: new Date().toISOString() });
  });

  // Invoice Parsing Endpoint
  app.post('/api/parse-invoice', upload.single('invoice'), async (req, res) => {
    const file = (req as any).file;
    if (!file) return res.status(400).json({ error: 'No file uploaded' });

    try {
      const data = await pdf(file.buffer);
      const text = data.text;
      
      // Auto-detect type
      const lowerText = text.toLowerCase();
      let type = 'PURCHASE'; // Default to purchase (stock increase)
      
      const salesKeywords = ['proforma', 'sales', 'quotation', 'dispatch', 'sale', 'sold to'];
      const purchaseKeywords = ['purchase', 'delivery', 'receipt', 'vendor', 'supplier', 'bought from'];
      
      const hasSales = salesKeywords.some(k => lowerText.includes(k));
      const hasPurchase = purchaseKeywords.some(k => lowerText.includes(k));
      
      if (hasSales && !hasPurchase) {
        type = 'SALES';
      } else if (hasPurchase) {
        type = 'PURCHASE';
      }

      // Simple extraction logic: Line-by-line
      const lines = text.split('\n');
      const extractedItems: any[] = [];
      
      lines.forEach(line => {
        const trimmedLine = line.trim();
        if (!trimmedLine || trimmedLine.length < 5) return;
        
        // Look for quantity patterns: "Item Name 10" or "Item Name Qty 10"
        const qtyMatch = trimmedLine.match(/[:\s](?:Qty|pcs|count|quantity)?[:\s]*(\d+)(?:\s|$)/i);
        if (qtyMatch) {
          const quantity = parseInt(qtyMatch[1]);
          if (quantity === 0) return;

          // The part before the quantity is likely the name/PN
          const rawName = trimmedLine.substring(0, qtyMatch.index).trim();
          
          // Basic filters for common non-item lines
          const upperName = rawName.toUpperCase();
          const noiseWords = ['TOTAL', 'SUBTOTAL', 'PAGE', 'TAX', 'VAT', 'INVOICE', 'DATE', 'SHIP', 'PHONE', 'EMAIL', 'ORDER', 'CLIENT', 'CUSTOMER'];
          
          if (rawName.length > 3 && !noiseWords.some(word => upperName.includes(word))) {
            extractedItems.push({
              rawName,
              quantity,
              partNumber: rawName.split(/[\s,]/)[0].replace(/[:]$/, ''), // First word as PN
              description: rawName
            });
          }
        }
      });

      res.json({
        type,
        rawText: text,
        items: extractedItems
      });
    } catch (err: any) {
      console.error('Invoice parse error:', err);
      res.status(500).json({ error: 'Failed to process PDF' });
    }
  });

  // Web Search Endpoint (SerpAPI Proxy)
  app.get('/api/web-search', async (req, res) => {
    const query = req.query.q as string;
    const apiKey = process.env.SERPAPI_KEY;
    
    if (!apiKey) {
      return res.status(404).json({ error: 'Web search not configured' });
    }

    try {
      const response = await fetch(`https://serpapi.com/search.json?q=${encodeURIComponent(query)}&engine=google&api_key=${apiKey}`);
      const data = await response.json();
      
      const results = (data.organic_results || []).slice(0, 5).map((r: any) => ({
        title: r.title,
        link: r.link,
        snippet: r.snippet
      }));

      res.json(results);
    } catch (e) {
      res.status(500).json({ error: 'Search request failed' });
    }
  });

  // REST API Endpoints
  app.get('/api/parts', async (req, res) => {
    try {
      const dbText = await fs.readFile(DB_FILE, 'utf-8');
      const db = JSON.parse(dbText);
      res.json(db.parts || []);
    } catch (e) {
      res.status(500).json({ error: 'Failed to read database' });
    }
  });

  app.post('/api/parts', async (req, res) => {
    try {
      const dbText = await fs.readFile(DB_FILE, 'utf-8');
      const db = JSON.parse(dbText);
      const newPart = req.body;
      db.parts = [...(db.parts || []), newPart];
      await fs.writeFile(DB_FILE, JSON.stringify(db, null, 2));
      io.emit('sync_update', { key: 'parts', data: db.parts });
      res.status(201).json(newPart);
    } catch (e) {
      res.status(500).json({ error: 'Failed to save part' });
    }
  });

  app.put('/api/parts/:id', async (req, res) => {
    try {
      const dbText = await fs.readFile(DB_FILE, 'utf-8');
      const db = JSON.parse(dbText);
      const updatedPart = req.body;
      db.parts = db.parts.map((p: any) => p.id === req.params.id ? updatedPart : p);
      await fs.writeFile(DB_FILE, JSON.stringify(db, null, 2));
      io.emit('sync_update', { key: 'parts', data: db.parts });
      res.json(updatedPart);
    } catch (e) {
      res.status(500).json({ error: 'Failed to update part' });
    }
  });

  app.delete('/api/parts/:id', async (req, res) => {
    try {
      const dbText = await fs.readFile(DB_FILE, 'utf-8');
      const db = JSON.parse(dbText);
      db.parts = db.parts.filter((p: any) => p.id !== req.params.id);
      await fs.writeFile(DB_FILE, JSON.stringify(db, null, 2));
      io.emit('sync_update', { key: 'parts', data: db.parts });
      res.status(204).send();
    } catch (e) {
      res.status(500).json({ error: 'Failed to delete part' });
    }
  });

  io.on('connection', async (socket) => {
    try {
      const dbText = await fs.readFile(DB_FILE, 'utf-8');
      const db = JSON.parse(dbText);
      socket.emit('sync_full', db);
    } catch (e) {
      console.error('Error sending full sync:', e);
    }

    socket.on('update_data', async ({ key, data }) => {
      try {
        const dbText = await fs.readFile(DB_FILE, 'utf-8');
        const db = dbText ? JSON.parse(dbText) : {};
        db[key] = data;
        await fs.writeFile(DB_FILE, JSON.stringify(db, null, 2));
        
        // Broadcast to all other clients
        socket.broadcast.emit('sync_update', { key, data });
      } catch (e) {
        console.error('Save error', e);
      }
    });

    socket.on('reset_db', async () => {
      try {
        const emptyDb = {
           parts: [],
           settings: null,
           invoices: [],
           drafts: [],
           recentSearches: []
        };
        await fs.writeFile(DB_FILE, JSON.stringify(emptyDb, null, 2));
        io.emit('sync_full', emptyDb);
      } catch(e) {}
    });
  });

  const isProduction = process.env.NODE_ENV === 'production';
  
  if (!isProduction && process.env.DISABLE_VITE !== 'true') {
    try {
      const vite = await createViteServer({
        server: { middlewareMode: true, hmr: false },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } catch (e) {
      console.log('Skipping Vite middleware');
    }
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => res.sendFile(path.join(distPath, 'index.html')));
  }

  const startListening = (port: number) => {
    server.listen(port, '0.0.0.0')
      .on('error', (err: any) => {
        if (err.code === 'EADDRINUSE') {
          console.log(`⚠️  Port ${port} is busy, trying ${port + 1}...`);
          startListening(port + 1);
        } else {
          console.error('Failed to start server:', err);
        }
      })
      .on('listening', async () => {
        const addr = server.address();
        const actualPort = typeof addr === 'string' ? addr : addr?.port;
        const localIp = getLocalIp();
        
        console.log(`\n=========================================`);
        console.log(`🚀 PRINTEX GLOBAL INVENTORY SYSTEM IS LIVE`);
        console.log(`=========================================`);
        console.log(`💻 Local access: http://localhost:${actualPort}`);
        console.log(`🌐 Domain access: http://printex.com (requires hosts mapping)`);
        console.log(`📱 Network access: http://${localIp}:${actualPort}`);
        
        // NGROK Tunneling for public access
        if (process.env.ENABLE_NGROK === 'true' || (process.env.NODE_ENV !== 'production' && !process.env.AIS_ENV)) {
           try {
             const url = await ngrok.connect(actualPort as number);
             console.log(`🌍 PUBLIC URL: ${url}`);
           } catch (err) {
             console.log(`⚠️ Ngrok skipped or failed (Already on public cloud?)`);
           }
        }

        console.log(`=========================================\n`);
        console.log(`Status: Real-time Sync Enabled via Socket.IO`);
        console.log(`Database: Persisting to ${DB_FILE}`);
      });
  };

  startListening(PORT);
}

startServer();
