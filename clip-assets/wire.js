/* Filter descriptions before uploading, caching and accepting a connection. */
(function (root) {
  'use strict';
  const local = address => {
    if (typeof address !== 'string') return false;
    if (/^[a-z\d][a-z\d-]{0,62}\.local\.?$/i.test(address)) return true;
    if (/^(?:f[cd][\da-f]{2}|fe[89ab][\da-f]):[\da-f:]+$/i.test(address)) {
      try { return !!new URL('http://[' + address + ']/'); } catch { return false; }
    }
    if (!/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(address)) return false;
    const parts = address.split('.').map(Number);
    const [a,b] = parts;
    return !parts.some(n=>n>255) && (a === 10 || a === 172 && b >= 16 && b <= 31 ||
      a === 192 && b === 168 || a === 169 && b === 254);
  };

  function clean(sdp, allowPassive = false) {
    if (typeof sdp !== 'string' || sdp.length > 12000) return null;
    const lines = [], types = new Set();
    let candidates = 0;
    for (const line of sdp.split(/\r?\n/)) {
      if (!line) continue;
      if (line.length > 600 || /[^\x20-\x7e]/.test(line)) return null;
      if (line.startsWith('a=candidate:')) {
        const fields = line.split(' ');
        if (!/^a=candidate:[\w+/-]{1,64} 1 udp \d{1,10} \S+ \d{1,5} typ host( \S+ \S+)*$/i.test(line) ||
            !local(fields[4]) || +fields[5] === 0 || +fields[5] > 65535) continue;
        // Strip related addresses, relays, TCP candidates and extra routes.
        lines.push(fields.slice(0,8).join(' '));
        candidates++;
      } else if (/^o=\S+ \d+ \d+ IN IP[46] \S+$/.test(line)) {
        lines.push(line.split(' ').slice(0,3).join(' ') + ' IN IP4 127.0.0.1');
      } else if (/^c=IN IP[46] \S+$/.test(line)) {
        lines.push('c=IN IP4 0.0.0.0');
      } else if (line.startsWith('m=')) {
        if (types.has('media') || !/^m=application \d+ UDP\/DTLS\/SCTP webrtc-datachannel$/i.test(line)) return null;
        types.add('media');
        lines.push('m=application 9 UDP/DTLS/SCTP webrtc-datachannel');
      } else if (/^(?:v=0|s=-|t=0 0|a=(?:group:BUNDLE [\w-]+|msid-semantic: *WMS(?: \*)?|mid:[\w-]+|ice-options:[\w -]+|setup:(?:active|passive|actpass)|sctp-port:\d+|max-message-size:\d+|end-of-candidates|sendrecv|extmap-allow-mixed|ice-ufrag:[A-Za-z0-9+/=_-]{4,256}|ice-pwd:[A-Za-z0-9+/=_-]{22,256}|fingerprint:sha-256 (?:[\da-f]{2}:){31}[\da-f]{2}))$/i.test(line)) {
        types.add(line.split(':')[0]);
        lines.push(line);
      }
    }
    // An endpoint that advertises no routes can initiate a check towards the
    // other endpoint's LAN-only address. Never use public or relay candidates.
    if (!candidates && allowPassive && !sdp.includes('a=candidate:')) {
      const end = lines.indexOf('a=end-of-candidates');
      if (end>=0) lines.splice(end,1);
    } else if (!candidates) return null;
    if (!['media','a=ice-pwd','a=ice-ufrag','a=fingerprint','a=sctp-port','a=mid','a=setup'].every(k=>types.has(k))) return null;
    return lines.join('\r\n') + '\r\n';
  }
  // A browser may replace the address in its selected-pair report with a
  // privacy label. ICE checks can also precede mDNS resolution: in that
  // case a masked peer-reflexive candidate may match an advertised mDNS
  // host port. Reject all explicit public addresses and never resolve labels.
  function selected(candidate, description) {
    if (!candidate) return true;
    const {type, address, port} = candidate;
    if (type==='relay' || type==='srflx') return false;
    if (local(address) || address==='::1' || address==='127.0.0.1') return true;
    if (type!=='host' && type!=='prflx') return false;
    if (address && address!=='0.0.0.0' && address!=='::' &&
        (address.includes(':') || /^[\d.]+$/.test(address.trim()))) return false;
    const valid = clean(description);
    if (!valid) return false;
    return valid.split('\r\n').some(line=>{
      if (!line.startsWith('a=candidate:')) return false;
      const fields=line.split(' ');
      if (type==='prflx' && !/\.local\.?$/i.test(fields[4])) return false;
      return local(fields[4]) && (!port || +fields[5]===Number(port));
    });
  }
  const api = {local, clean, selected};
  if (typeof module !== 'undefined') module.exports = api;
  else root.ClipWire = api;
})(typeof window === 'undefined' ? null : window);
