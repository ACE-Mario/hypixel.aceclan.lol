// Site settings shared by every page.
//
// Profile data now loads through the clan PC (jerry.aceclan.lol/mc/hypixel/...), which keeps the Hypixel
// key in G:\Discord\data\hypixel_key.txt. Launchers\Update Hypixel key.bat updates that file and this one.
//
// hypixelApiKey: only a fallback, used when the clan PC can't be reached. This file is public, so anyone
// can see the key. Leave it '' to never send a key from visitors' browsers.
window.ACE_CONFIG = {
  hypixelApiKey: '7908348a-f3fa-4ed3-a8b8-dca80abde46a',
};
