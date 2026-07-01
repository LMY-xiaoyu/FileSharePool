import { NextResponse } from "next/server";
import os from "os";

function scoreAddress(address: string) {
  if (address.startsWith("10.")) return 1;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(address)) return 2;
  if (address.startsWith("192.168.")) return 3;
  return 10;
}

export async function GET() {
  const interfaces = os.networkInterfaces();
  const addresses = Object.values(interfaces)
    .flatMap((items) => items || [])
    .filter((item) => item.family === "IPv4" && !item.internal)
    .map((item) => item.address)
    .filter((address) => !address.startsWith("169.254."))
    .sort((a, b) => scoreAddress(a) - scoreAddress(b));

  return NextResponse.json({
    host: addresses[0] || null,
    addresses,
  });
}
