interface Env {
  DB?: D1Database;
  DEVICE_KV?: KVNamespace;
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Content-Type": "application/json"
  };

  try {
    const body: any = await request.json().catch(() => ({}));
    const clientDna = body.clientDna || body.dna || "DNA-UNKNOWN";

    // Extract network context from Cloudflare request headers
    const clientIp = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for") || "127.0.0.1";
    
    // Compute IP Subnet
    let ipSubnet = "127.0.0.0";
    if (clientIp.includes(".")) {
      const parts = clientIp.split(".");
      if (parts.length === 4) {
        ipSubnet = `${parts[0]}.${parts[1]}.${parts[2]}.0`;
      }
    } else if (clientIp.includes(":")) {
      const parts = clientIp.split(":");
      ipSubnet = parts.slice(0, 3).join(":") + "::/48";
    }

    // Hash client hardware signature with IP Subnet to derive master device DNA
    const encoder = new TextEncoder();
    const rawMasterData = `${clientDna}||subnet:${ipSubnet}`;
    const dataUint8 = encoder.encode(rawMasterData);
    const hashBuffer = await crypto.subtle.digest("SHA-256", dataUint8);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hexHash = hashArray.map(b => b.toString(16).padStart(2, "0")).join("");
    const shortMasterHash = hexHash.substring(0, 6).toUpperCase();
    const masterDeviceDna = `DNA-MASTER-${shortMasterHash}`;

    const now = Date.now();
    let isPro = false;
    let clearanceRank = "OPERATIVE";

    // D1 Database persistence & lookup
    if (env.DB) {
      try {
        await env.DB.prepare(`
          CREATE TABLE IF NOT EXISTS device_dna_records (
            device_dna TEXT PRIMARY KEY,
            master_dna TEXT,
            ip_subnet TEXT,
            clearance_rank TEXT,
            is_pro INTEGER,
            last_seen INTEGER,
            created_at INTEGER
          )
        `).run();

        const existing: any = await env.DB.prepare(`
          SELECT clearance_rank, is_pro FROM device_dna_records WHERE device_dna = ? OR master_dna = ?
        `).bind(clientDna, masterDeviceDna).first();

        if (existing) {
          isPro = Boolean(existing.is_pro);
          clearanceRank = existing.clearance_rank || "OPERATIVE";
        }

        await env.DB.prepare(`
          INSERT INTO device_dna_records (device_dna, master_dna, ip_subnet, clearance_rank, is_pro, last_seen, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(device_dna) DO UPDATE SET
            master_dna = excluded.master_dna,
            ip_subnet = excluded.ip_subnet,
            last_seen = excluded.last_seen
        `).bind(
          clientDna,
          masterDeviceDna,
          ipSubnet,
          clearanceRank,
          isPro ? 1 : 0,
          now,
          now
        ).run();
      } catch (dbErr) {
        console.error("D1 device DNA storage error:", dbErr);
      }
    }

    if (env.DEVICE_KV) {
      await env.DEVICE_KV.put(`dna:${clientDna}`, JSON.stringify({
        masterDeviceDna,
        ipSubnet,
        clearanceRank,
        isPro,
        lastSeen: now
      }));
    }

    return new Response(JSON.stringify({
      success: true,
      clientDna,
      masterDeviceDna,
      ipSubnet,
      clearanceRank,
      isPro
    }), {
      status: 200,
      headers: corsHeaders
    });

  } catch (err: any) {
    console.error("DNA processing error:", err);
    return new Response(JSON.stringify({ error: "Failed to process device DNA." }), {
      status: 500,
      headers: corsHeaders
    });
  }
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    }
  });
};
