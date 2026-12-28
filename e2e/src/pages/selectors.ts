// Shared DOM selectors for HotMic (identical on web and Android WebView)
// Note: WDIO uses CSS selectors primarily, XPath for text matching

export const Selectors = {
  // Home screen
  nameInput: 'input[placeholder="e.g. GhostRider"]',
  codeInput: 'input[placeholder="········"]',
  createButton: '//button[contains(text(), "Create channel")]',
  joinButton: '//button[contains(text(), "Join channel")]',

  // Channel screen
  participantActions: (name: string) =>
    `button[aria-label="Actions for ${name}"]`,

  // Control bar
  cameraButton: '//button[contains(text(), "Camera")]',
  leaveButton: '//button[contains(text(), "Leave")]',
  confirmLeaveButton: '//button[contains(text(), "Tap again")]',

  // Sheets
  sheet: '[role="dialog"]',
  sheetClose: 'button[aria-label="Close"]',

  // Transfers
  acceptButton: '//button[contains(text(), "Accept")]',

  // Inputs (hidden)
  filesInput: 'input[type="file"][multiple]:not([webkitdirectory])',
} as const;
