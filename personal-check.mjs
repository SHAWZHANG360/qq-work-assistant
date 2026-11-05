// A negative check is limited to supplied material, never to an unseen full list.
export function finalizePersonalCheck(check, input, preferences) {
  if (!check || check.status === 'not_applicable') return check;
  const name = preferences?.ownerProfile?.name?.trim();
  const normalize = x => String(x ?? '').normalize('NFKC').replace(/\s/g, '');
  const uncertain = () => ({ status: 'uncertain', evidence: '' });
  if (!name) return uncertain();
  if (check.status === 'matched') {
    if (!input.text.includes(check.evidence) || !normalize(check.evidence).includes(normalize(name))) return uncertain();
    // Unclear OCR cannot support a confident personal match.
    if (input.imageUncertain || input.documentUncertain) return uncertain();
  }
  if (check.status === 'not_found') {
    if (normalize(input.text).includes(normalize(name)) || input.imageUncertain || input.documentUncertain || input.hasAttachments) return uncertain();
  }
  return check;
}

export function personalCheckLine(check) {
  if (check?.status === 'matched') return '【名单核对】已在提供的名单中找到你的姓名。';
  if (check?.status === 'not_found') return '【名单核对】提供的名单中未找到你的姓名；不代表未提供的部分。';
  if (check?.status === 'uncertain') return '【名单核对】现有材料或姓名配置不足以确定，请补充完整清晰名单或本人姓名。';
  return '';
}
