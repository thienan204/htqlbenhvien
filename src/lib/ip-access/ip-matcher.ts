export type ProxyMode = 'NGINX' | 'CLOUDFLARE' | 'CUSTOM_HEADER' | 'DIRECT';

/**
 * Chuẩn hóa chuỗi địa chỉ IP (loại bỏ khoảng trắng, tiền tố IPv4-mapped IPv6 `::ffff:`, và cổng nếu có).
 */
export function normalizeIp(rawIp: string | null | undefined): string {
    if (!rawIp) return '';
    let ip = rawIp.trim();
    if (!ip) return '';

    // Bóc IPv4-mapped IPv6, ví dụ ::ffff:123.18.206.22 -> 123.18.206.22
    if (ip.toLowerCase().startsWith('::ffff:')) {
        ip = ip.slice(7);
    }

    // Bỏ port nếu là IPv4:port, ví dụ 123.18.206.22:54321
    const ipv4PortMatch = ip.match(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/);
    if (ipv4PortMatch) {
        ip = ipv4PortMatch[1];
    }

    // Chuẩn hóa loopback IPv6 về dạng dễ đối chiếu
    if (ip === '::1') return '::1';

    return ip;
}

/**
 * Kiểm tra định dạng IPv4 hợp lệ và chuyển thành số nguyên 32-bit unsigned.
 */
export function ipv4ToInt(ip: string): number | null {
    const parts = ip.split('.');
    if (parts.length !== 4) return null;
    let num = 0;
    for (const part of parts) {
        if (!/^\d+$/.test(part)) return null;
        const octet = Number(part);
        if (octet < 0 || octet > 255) return null;
        num = (num << 8) | octet;
    }
    return num >>> 0;
}

/**
 * Kiểm tra một chuỗi rule có hợp lệ là IP đơn (IPv4/::1) hoặc CIDR IPv4 hay không.
 */
export function isValidIpOrCidr(rule: string): boolean {
    const trimmed = normalizeIp(rule);
    if (!trimmed) return false;
    if (trimmed === '::1' || trimmed === 'localhost') return true;

    if (trimmed.includes('/')) {
        const [base, prefixStr] = trimmed.split('/');
        if (!base || !prefixStr || !/^\d+$/.test(prefixStr)) return false;
        const prefix = Number(prefixStr);
        if (prefix < 0 || prefix > 32) return false;
        return ipv4ToInt(base) !== null;
    }

    if (ipv4ToInt(trimmed) !== null) return true;

    // Hỗ trợ IPv6 thuần cơ bản
    return /^[0-9a-fA-F:]+$/.test(trimmed) && trimmed.includes(':');
}

/**
 * So khớp một địa chỉ IP với một rule (IP đơn hoặc CIDR IPv4).
 */
export function matchIpAgainstRule(clientIpRaw: string, ruleRaw: string): boolean {
    const clientIp = normalizeIp(clientIpRaw);
    const rule = normalizeIp(ruleRaw);
    if (!clientIp || !rule) return false;

    // Coi loopback IPv4 và IPv6 tương đương khi đối chiếu local
    const isClientLoopback = clientIp === '127.0.0.1' || clientIp === '::1';
    const isRuleLoopback = rule === '127.0.0.1' || rule === '::1' || rule === 'localhost';
    if (isClientLoopback && isRuleLoopback) return true;

    if (rule.includes('/')) {
        const [networkIp, prefixStr] = rule.split('/');
        const prefix = Number(prefixStr);
        const clientInt = ipv4ToInt(clientIp);
        const networkInt = ipv4ToInt(networkIp);
        if (clientInt === null || networkInt === null || Number.isNaN(prefix) || prefix < 0 || prefix > 32) {
            return false;
        }
        const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
        return (clientInt & mask) === (networkInt & mask);
    }

    return clientIp.toLowerCase() === rule.toLowerCase();
}

export function matchIpAgainstList(clientIp: string, rules: string[]): boolean {
    return rules.some((rule) => matchIpAgainstRule(clientIp, rule));
}

export interface ResolveIpOptions {
    proxyMode: ProxyMode;
    customHeaderName?: string;
    trustedProxies?: string[];
    directRemoteIp?: string | null;
}

/**
 * Rút trích IP thật của client theo cấu hình hạ tầng mạng.
 * Chống giả mạo X-Forwarded-For bằng cách lấy phần tử từ phải sang trái bỏ qua Trusted Proxies.
 */
export function resolveClientIpFromHeaders(headers: Headers, options: ResolveIpOptions): string {
    const trusted = options.trustedProxies && options.trustedProxies.length > 0
        ? options.trustedProxies
        : ['127.0.0.1', '::1'];

    const parseForwardedChain = (headerVal: string | null): string => {
        if (!headerVal) return '';
        const list = headerVal
            .split(',')
            .map((item) => normalizeIp(item))
            .filter(Boolean);
        if (list.length === 0) return '';

        // Duyệt từ phải sang trái: bỏ qua các IP proxy nội bộ tin cậy để tránh giả mạo đầu chuỗi
        for (let i = list.length - 1; i >= 0; i--) {
            if (!matchIpAgainstList(list[i], trusted)) {
                return list[i];
            }
        }
        return list[0];
    };

    const xRealIp = normalizeIp(headers.get('x-real-ip'));
    const xForwardedFor = parseForwardedChain(headers.get('x-forwarded-for'));
    const cfConnectingIp = normalizeIp(headers.get('cf-connecting-ip'));

    switch (options.proxyMode) {
        case 'CLOUDFLARE':
            return cfConnectingIp || xRealIp || xForwardedFor || normalizeIp(options.directRemoteIp) || '127.0.0.1';
        case 'CUSTOM_HEADER': {
            const headerName = (options.customHeaderName || 'x-forwarded-for').trim().toLowerCase();
            const customVal = headerName === 'x-forwarded-for'
                ? xForwardedFor
                : parseForwardedChain(headers.get(headerName));
            return customVal || xRealIp || xForwardedFor || normalizeIp(options.directRemoteIp) || '127.0.0.1';
        }
        case 'DIRECT':
            return normalizeIp(options.directRemoteIp) || xRealIp || '127.0.0.1';
        case 'NGINX':
        default:
            return xRealIp || xForwardedFor || normalizeIp(options.directRemoteIp) || '127.0.0.1';
    }
}

