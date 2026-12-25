import { accessContracts } from "@/modules/access/domain"
import { defineRoute, defineTokenRoute } from "../define-route"

export const accessRoutes = [
  defineRoute(accessContracts.state, (use) => use.access.getState),
  defineTokenRoute(accessContracts.startSetUp, (use) => use.access.startSetUp),
  defineTokenRoute(accessContracts.finishSetUp, (use) => use.access.finishSetUp),
  defineRoute(accessContracts.startSignIn, (use) => use.access.startSignIn),
  defineTokenRoute(accessContracts.finishSignIn, (use) => use.access.finishSignIn),
  defineTokenRoute(accessContracts.startRecovery, (use) => use.access.startRecovery),
  defineTokenRoute(accessContracts.finishRecovery, (use) => use.access.finishRecovery),
  defineRoute(accessContracts.startUnlock, (use) => use.access.startUnlock),
  defineTokenRoute(accessContracts.finishUnlock, (use) => use.access.finishUnlock),
  defineTokenRoute(accessContracts.unlockWithPin, (use) => use.access.unlockWithPin),
  defineRoute(accessContracts.lock, (use) => use.access.lock),
  defineTokenRoute(accessContracts.signOut, (use) => use.access.signOut),
  defineRoute(accessContracts.touch, (use) => use.access.reportTouch),
  defineRoute(accessContracts.devices, (use) => use.access.listDevices),
  defineRoute(accessContracts.signOutDevice, (use) => use.access.signOutDevice),
  defineRoute(accessContracts.passkeys, (use) => use.access.listPasskeys),
  defineRoute(accessContracts.startFresh, (use) => use.access.startFresh),
  defineTokenRoute(accessContracts.finishFresh, (use) => use.access.finishFresh),
  defineRoute(accessContracts.setPin, (use) => use.access.setPin),
  defineRoute(accessContracts.startAddPasskey, (use) => use.access.startAddPasskey),
  defineRoute(accessContracts.addPasskey, (use) => use.access.addPasskey),
  defineRoute(accessContracts.removePasskey, (use) => use.access.removePasskey),
  defineRoute(accessContracts.newCodes, (use) => use.access.newCodes),
  defineRoute(accessContracts.codesSaved, (use) => use.access.codesSaved),
]
