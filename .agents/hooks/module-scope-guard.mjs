import fs from 'node:fs';
import path from 'node:path';

/**
 * Đọc toàn bộ dữ liệu JSON từ stdin do Antigravity truyền vào hook.
 */
async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8').trim();
}

/**
 * Chuẩn hóa đường dẫn để so sánh an toàn trên Windows/POSIX.
 */
function normalizeForCompare(targetPath) {
  const resolved = path.resolve(targetPath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * Kiểm tra targetPath có nằm trong (hoặc trùng với) basePath hay không.
 */
function isPathWithin(targetPath, basePath) {
  const normTarget = normalizeForCompare(targetPath);
  const normBase = normalizeForCompare(basePath);
  const rel = path.relative(normBase, normTarget);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Lấy đường dẫn file module-scope.json riêng của từng phiên chat.
 */
function getScopeFilePath(payload) {
  if (!payload?.artifactDirectoryPath || typeof payload.artifactDirectoryPath !== 'string') {
    return null;
  }
  return path.join(payload.artifactDirectoryPath, 'scratch', 'module-scope.json');
}

/**
 * Nhắc AI chốt 1 module/1 chức năng ở đầu lượt nếu phiên chat chưa có module-scope.json.
 */
function handlePreInvocation(payload) {
  if (payload.invocationNum !== 0) {
    return {};
  }

  const scopeFilePath = getScopeFilePath(payload);
  if (!scopeFilePath || fs.existsSync(scopeFilePath)) {
    return {};
  }

  return {
    injectSteps: [
      {
        systemMessage: {
          systemMessage:
            '[SINGLE-MODULE LOCK] Phiên chat này CHƯA khóa phạm vi module (chưa có `scratch/module-scope.json`). Nếu yêu cầu của người dùng chưa chỉ rõ 1 module & 1 chức năng cụ thể, BẮT BUỘC hỏi lại để chốt phạm vi trước. Khi đã rõ phạm vi, hãy tạo file `scratch/module-scope.json` trong thư mục artifact của phiên chat trước khi chỉnh sửa code.'
        }
      }
    ]
  };
}

/**
 * Kiểm tra quyền ghi/sửa file trước khi thực thi edit_file hoặc write_file.
 */
function handlePreToolUse(payload) {
  const args = payload?.toolCall?.args ?? {};
  const rawPath = args.Path ?? args.path ?? args.file_path ?? args.TargetFile;

  if (!rawPath || typeof rawPath !== 'string') {
    return { decision: 'allow' };
  }

  const workspaceRoot =
    (Array.isArray(payload.workspacePaths) && payload.workspacePaths[0]) ||
    payload.cwd ||
    process.cwd();

  const resolvedTarget = path.isAbsolute(rawPath)
    ? path.resolve(rawPath)
    : path.resolve(workspaceRoot, rawPath);

  const scopeFilePath = getScopeFilePath(payload);

  // Cho phép ghi file trong artifactDirectoryPath (trừ việc tự ý sửa module-scope.json sau khi đã khóa)
  if (
    payload?.artifactDirectoryPath &&
    isPathWithin(resolvedTarget, payload.artifactDirectoryPath)
  ) {
    if (
      scopeFilePath &&
      normalizeForCompare(resolvedTarget) === normalizeForCompare(scopeFilePath) &&
      fs.existsSync(scopeFilePath)
    ) {
      let moduleLabel = 'hiện tại';
      try {
        const currentScope = JSON.parse(fs.readFileSync(scopeFilePath, 'utf8'));
        if (currentScope?.moduleName) {
          moduleLabel = currentScope.moduleName;
        }
      } catch {
        // Bỏ qua lỗi parse khi đọc nhãn hiển thị
      }
      return {
        decision: 'force_ask',
        reason: `[SINGLE-MODULE LOCK] Phiên chat đang khóa ở module "${moduleLabel}". AI đang muốn chỉnh sửa file cấu hình phạm vi (module-scope.json); bạn có cho phép thay đổi/mở rộng phạm vi không?`
      };
    }
    return { decision: 'allow' };
  }

  if (!scopeFilePath || !fs.existsSync(scopeFilePath)) {
    const displayPath = path.relative(workspaceRoot, resolvedTarget) || resolvedTarget;
    return {
      decision: 'force_ask',
      reason: `[SINGLE-MODULE LOCK] Phiên chat chưa chốt phạm vi 1 module/1 chức năng (thiếu module-scope.json). Bạn có cho phép AI sửa/tạo file "${displayPath}" không?`
    };
  }

  let scope;
  try {
    scope = JSON.parse(fs.readFileSync(scopeFilePath, 'utf8'));
  } catch {
    return {
      decision: 'force_ask',
      reason: '[SINGLE-MODULE LOCK] File module-scope.json bị lỗi định dạng. Vui lòng xác nhận thủ công cho thao tác sửa file này.'
    };
  }

  const allowedEntries = [
    ...(Array.isArray(scope?.allowedPaths) ? scope.allowedPaths : []),
    ...(Array.isArray(scope?.crossModuleApprovedPaths) ? scope.crossModuleApprovedPaths : [])
  ].filter((entry) => typeof entry === 'string' && entry.trim().length > 0);

  if (allowedEntries.length === 0) {
    return {
      decision: 'force_ask',
      reason: '[SINGLE-MODULE LOCK] Cấu hình module-scope.json chưa khai báo allowedPaths hợp lệ. Vui lòng xác nhận cho phép sửa file này.'
    };
  }

  for (const entry of allowedEntries) {
    const resolvedAllowed = path.isAbsolute(entry)
      ? path.resolve(entry)
      : path.resolve(workspaceRoot, entry);
    if (isPathWithin(resolvedTarget, resolvedAllowed)) {
      return { decision: 'allow' };
    }
  }

  const displayPath = path.relative(workspaceRoot, resolvedTarget) || resolvedTarget;
  const moduleLabel = scope?.moduleName || 'chưa đặt tên';
  return {
    decision: 'force_ask',
    reason: `[SINGLE-MODULE LOCK] File "${displayPath}" nằm ngoài phạm vi module đang khóa ("${moduleLabel}"). Bạn có cho phép kết nối/chỉnh sửa file này không?`
  };
}

async function main() {
  const rawInput = await readStdin();
  if (!rawInput) {
    process.stdout.write('{}');
    return;
  }

  let payload;
  try {
    payload = JSON.parse(rawInput);
  } catch {
    process.stdout.write('{}');
    return;
  }

  let output = {};
  if (payload.hookEventName === 'PreInvocation') {
    output = handlePreInvocation(payload);
  } else if (payload.hookEventName === 'PreToolUse') {
    output = handlePreToolUse(payload);
  }

  process.stdout.write(JSON.stringify(output));
}

main().catch(() => {
  process.stdout.write('{}');
});

