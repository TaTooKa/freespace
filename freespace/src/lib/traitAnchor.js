function traitAnchorForTitle(title) {
  return encodeURIComponent(title).replace(/%20/g, '-').toLowerCase();
}

module.exports = { traitAnchorForTitle };
