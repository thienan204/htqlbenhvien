const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
const UNITS = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ', 'triệu tỷ'];

function readThreeDigits(num: number, showZeroHundred: boolean): string {
    const hundred = Math.floor(num / 100);
    const ten = Math.floor((num % 100) / 10);
    const unit = num % 10;
    const parts: string[] = [];

    if (hundred > 0 || showZeroHundred) {
        parts.push(`${DIGITS[hundred]} trăm`);
    }

    if (ten > 1) {
        parts.push(`${DIGITS[ten]} mươi`);
        if (unit === 1) {
            parts.push('mốt');
        } else if (unit === 4) {
            parts.push('tư');
        } else if (unit === 5) {
            parts.push('lăm');
        } else if (unit > 0) {
            parts.push(DIGITS[unit]);
        }
    } else if (ten === 1) {
        parts.push('mười');
        if (unit === 5) {
            parts.push('lăm');
        } else if (unit > 0) {
            parts.push(DIGITS[unit]);
        }
    } else if (unit > 0) {
        if (hundred > 0 || showZeroHundred) {
            parts.push('lẻ');
        }
        parts.push(DIGITS[unit]);
    }

    return parts.join(' ').trim();
}

/**
 * Chuyển số tiền VNĐ nguyên dương sang chữ tiếng Việt chuẩn kế toán.
 */
export function numberToVietnameseCurrencyText(amount: number): string {
    const rounded = Math.round(Number.isFinite(amount) ? amount : 0);
    if (rounded <= 0) {
        return 'Không đồng./.';
    }

    let remaining = rounded;
    const groups: number[] = [];
    while (remaining > 0) {
        groups.push(remaining % 1000);
        remaining = Math.floor(remaining / 1000);
    }

    const parts: string[] = [];
    for (let i = groups.length - 1; i >= 0; i--) {
        const groupVal = groups[i];
        if (groupVal === 0) continue;
        const showZeroHundred = i < groups.length - 1;
        const groupText = readThreeDigits(groupVal, showZeroHundred);
        const unitLabel = UNITS[i] || '';
        parts.push(unitLabel ? `${groupText} ${unitLabel}` : groupText);
    }

    const sentence = parts.join(' ').replace(/\s+/g, ' ').trim();
    const capitalized = sentence.charAt(0).toUpperCase() + sentence.slice(1);
    return `${capitalized} đồng chẵn./.`;
}

