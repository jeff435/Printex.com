import fs from 'fs';
import path from 'path';

const file = path.join(process.cwd(), 'src/App.tsx');
let content = fs.readFileSync(file, 'utf-8');

// We have function names tracking state: syncParts, syncSettings, syncInvoices, syncDrafts, syncSearches

// Replacing setParts(...)
content = content.replace(/setParts\((.*?)\)/g, (match, p1) => {
  // If it's inside our own sync function, don't replace it
  if (p1 === 'newParts' || p1 === 'data.parts' || p1 === 'update.data' || p1 === 'INITIAL_PARTS') return match;
  
  if (p1.startsWith('prev =>')) {
     const inner = p1.substring(7).trim();
     return `syncParts(${inner.replace(/prev/g, 'parts')})`;
  } else if (p1.startsWith('(prev) =>')) {
     const inner = p1.substring(9).trim();
     return `syncParts(${inner.replace(/prev/g, 'parts')})`;
  }
  return `syncParts(${p1})`;
});

// Replacing setGeneratedInvoices(...)
content = content.replace(/setGeneratedInvoices\((.*?)\)/g, (match, p1) => {
  if (p1 === 'newInvoices' || p1 === 'data.invoices' || p1 === 'update.data') return match;
  
  if (p1.startsWith('prev =>')) {
     const inner = p1.substring(7).trim();
     return `syncInvoices(${inner.replace(/prev/g, 'generatedInvoices')})`;
  }
  return `syncInvoices(${p1})`;
});

// Replacing setInvoiceDrafts(...)
content = content.replace(/setInvoiceDrafts\((.*?)\)/g, (match, p1) => {
  if (p1 === 'newDrafts' || p1 === 'data.drafts' || p1 === 'update.data') return match;
  
  if (p1.startsWith('prev =>')) {
     const inner = p1.substring(7).trim();
     return `syncDrafts(${inner.replace(/prev/g, 'invoiceDrafts')})`;
  }
  return `syncDrafts(${p1})`;
});

// Replacing setSettings(...)
content = content.replace(/setSettings\((.*?)\)/g, (match, p1) => {
  if (p1 === 'newSettings' || p1 === 'data.settings' || p1 === 'update.data') return match;
  
  if (p1.startsWith('prev =>')) {
     const inner = p1.substring(7).trim();
     return `syncSettings(${inner.replace(/prev/g, 'settings')})`;
  }
  return `syncSettings(${p1})`;
});

// Replacing setRecentSearches(...)
content = content.replace(/setRecentSearches\((.*?)\)/g, (match, p1) => {
  if (p1 === 'newSearches' || p1 === 'data.recentSearches' || p1 === 'update.data') return match;
  
  if (p1.startsWith('prev =>')) {
     const inner = p1.substring(7).trim();
     return `syncSearches(${inner.replace(/prev/g, 'recentSearches')})`;
  }
  return `syncSearches(${p1})`;
});

fs.writeFileSync(file, content);
console.log('App.tsx updated!');
