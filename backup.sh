#!/bin/bash

# ==========================================================
# SCRIPT BACKUP TỰ ĐỘNG DỮ LIỆU HTQLBENHVIEN
# Tự động sao lưu PostgreSQL Database, thư mục Uploads và .env
# ==========================================================

set -euo pipefail

# Tự động lấy thư mục gốc của dự án
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Thư mục lưu trữ backup (mặc định trong ./backups hoặc biến môi trường BACKUP_DIR)
BACKUP_DIR="${BACKUP_DIR:-$PROJECT_DIR/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
DATE=$(date +"%Y%m%d_%H%M%S")
TARGET_DIR="$BACKUP_DIR/$DATE"
BACKUP_SUCCESS=0

echo "=================================================="
echo "🕒 [$(date +'%Y-%m-%d %H:%M:%S')] BẮT ĐẦU BACKUP HỆ THỐNG"
echo "=================================================="

# 1. Xác định container Database đang chạy TRƯỚC khi tạo thư mục
RUNNING_CONTAINERS=$(docker ps --format '{{.Names}}' 2>/dev/null || true)
DB_CONTAINER="${DB_CONTAINER:-}"
if [ -z "$DB_CONTAINER" ]; then
    if echo "$RUNNING_CONTAINERS" | grep -qx "htqlbenhvien-db"; then
        DB_CONTAINER="htqlbenhvien-db"
    elif echo "$RUNNING_CONTAINERS" | grep -qx "htqlbenhvien-db-dev"; then
        DB_CONTAINER="htqlbenhvien-db-dev"
    else
        DB_CONTAINER="htqlbenhvien-db"
    fi
fi

if ! echo "$RUNNING_CONTAINERS" | grep -qx "$DB_CONTAINER"; then
    echo "❌ Lỗi: Container ${DB_CONTAINER} không chạy! Hủy tiến trình backup."
    exit 1
fi

# 2. Lấy thông tin POSTGRES_USER / POSTGRES_DB trực tiếp từ container DB (fallback .env an toàn)
CONTAINER_DB_USER=$(docker exec "$DB_CONTAINER" printenv POSTGRES_USER 2>/dev/null | tr -d '\r' || true)
CONTAINER_DB_NAME=$(docker exec "$DB_CONTAINER" printenv POSTGRES_DB 2>/dev/null | tr -d '\r' || true)

read_env_var() {
    local key="$1"
    if [ -f "$PROJECT_DIR/.env" ]; then
        grep -E "^${key}=" "$PROJECT_DIR/.env" | tail -n 1 | cut -d '=' -f2- | tr -d '\r' | sed -e 's/^["'\'']//' -e 's/["'\'']$//' || true
    fi
}

DB_USER="${POSTGRES_USER:-${CONTAINER_DB_USER:-$(read_env_var POSTGRES_USER)}}"
DB_NAME="${POSTGRES_DB:-${CONTAINER_DB_NAME:-$(read_env_var POSTGRES_DB)}}"
DB_USER="${DB_USER:-postgres}"
DB_NAME="${DB_NAME:-htqldb}"

# 3. Tạo thư mục đích và gắn cleanup nếu lỗi giữa chừng
cleanup_incomplete() {
    if [ "$BACKUP_SUCCESS" -ne 1 ] && [ -n "${TARGET_DIR:-}" ] && [ -d "$TARGET_DIR" ]; then
        echo "🧹 Backup thất bại, đang dọn thư mục dở dang: $TARGET_DIR"
        rm -rf "$TARGET_DIR"
    fi
}
trap cleanup_incomplete EXIT

mkdir -p "$TARGET_DIR"
chmod 700 "$TARGET_DIR" 2>/dev/null || true

# 4. Sao lưu cơ sở dữ liệu PostgreSQL và kiểm tra toàn vẹn gzip
DB_FILE="$TARGET_DIR/db_${DB_NAME}.sql.gz"
echo "📦 Đang sao lưu Database (${DB_NAME} @ ${DB_CONTAINER})..."
docker exec "$DB_CONTAINER" pg_dump -U "$DB_USER" "$DB_NAME" | gzip > "$DB_FILE"

if [ ! -s "$DB_FILE" ]; then
    echo "❌ Lỗi: File backup database rỗng!"
    exit 1
fi

if ! gzip -t "$DB_FILE"; then
    echo "❌ Lỗi: File backup database bị hỏng định dạng gzip!"
    exit 1
fi
chmod 600 "$DB_FILE" 2>/dev/null || true
echo "✅ Đã sao lưu & kiểm tra toàn vẹn DB: $DB_FILE"

# 5. Sao lưu thư mục Uploads và file .env (độc lập, không bỏ sót .env nếu chưa có uploads)
TAR_ITEMS=()
[ -d "$PROJECT_DIR/public/uploads" ] && TAR_ITEMS+=("public/uploads")
[ -f "$PROJECT_DIR/.env" ] && TAR_ITEMS+=(".env")

if [ "${#TAR_ITEMS[@]}" -gt 0 ]; then
    echo "📦 Đang sao lưu tệp tin (${TAR_ITEMS[*]})..."
    tar -czf "$TARGET_DIR/uploads.tar.gz" -C "$PROJECT_DIR" "${TAR_ITEMS[@]}"
    gzip -t "$TARGET_DIR/uploads.tar.gz"
    chmod 600 "$TARGET_DIR/uploads.tar.gz" 2>/dev/null || true
    echo "✅ Đã sao lưu tệp tin thành công: $TARGET_DIR/uploads.tar.gz"
else
    echo "ℹ️ Không có thư mục public/uploads hoặc file .env để đóng gói."
fi

# 6. Đánh dấu thành công trước khi dọn bản backup cũ
BACKUP_SUCCESS=1

echo "🧹 Đang dọn dẹp các bản backup cũ hơn $RETENTION_DAYS ngày..."
find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -mtime +"$RETENTION_DAYS" -exec rm -rf {} +

# 7. Thông báo hoàn tất
BACKUP_SIZE=$(du -sh "$TARGET_DIR" | cut -f1)
echo "=================================================="
echo "🎉 HOÀN TẤT BACKUP THÀNH CÔNG!"
echo "📁 Thư mục lưu trữ: $TARGET_DIR"
echo "📊 Dung lượng gói: $BACKUP_SIZE"
echo "=================================================="
