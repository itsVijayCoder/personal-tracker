import type { CDPSession, Page } from "@playwright/test"

type Credential = Awaited<ReturnType<Fingerprint["passkeys"]>>[number]

/** Chrome's virtual passkey device in one browser page. It always sees the finger of its owner. */
export class Fingerprint {
  private constructor(
    private readonly chrome: CDPSession,
    private readonly authenticatorId: string,
  ) {}

  /** `usb` is a security key, which can be there beside the reader of the device itself. */
  static async on(page: Page, transport: "internal" | "usb" = "internal"): Promise<Fingerprint> {
    const chrome = await page.context().newCDPSession(page)
    await chrome.send("WebAuthn.enable")
    const { authenticatorId } = await chrome.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport,
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    })
    return new Fingerprint(chrome, authenticatorId)
  }

  async passkeys() {
    const { authenticatorId } = this
    return (await this.chrome.send("WebAuthn.getCredentials", { authenticatorId })).credentials
  }

  /** Brings passkeys of another device here, as Apple and Google do between devices of one person. */
  async sync(passkeys: Credential[]): Promise<void> {
    const { authenticatorId } = this
    for (const credential of passkeys) {
      await this.chrome.send("WebAuthn.addCredential", { authenticatorId, credential })
    }
  }

  /** Whether it recognises the finger from now on. */
  async recognises(isUserVerified: boolean): Promise<void> {
    const { authenticatorId } = this
    await this.chrome.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified })
  }
}
