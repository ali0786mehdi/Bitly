import React, { useEffect, useState } from "react";
import QRCode from "qrcode";

export default function LinkQR({ url, code }) {
  const [qr, setQR] = useState("");
  const [error, setError] = useState(false);

  useEffect(() => {
    let current = true;
    QRCode.toDataURL(url, { width: 300, margin: 3 })
      .then(image => { if (current) setQR(image); })
      .catch(() => { if (current) setError(true); });
    return () => { current = false; };
  }, [url]);

  return <section className="details qr" aria-label={`QR code for ${code}`}>
    {error ? <p role="alert">Could not generate this QR code.</p> :
      qr ? <><img src={qr} alt={`QR code for ${url}`} width="144" height="144" />
        <div><h3>Scan to open /{code}</h3><a download={`snip-${code}.png`} href={qr}>Download PNG</a></div></> :
        <p role="status">Generating QR code…</p>}
  </section>;
}
