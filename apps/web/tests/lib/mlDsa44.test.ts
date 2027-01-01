import { describe, expect, it } from 'vitest';
import {
  Account,
  AccountAddress,
  AccountAuthenticatorSingleKey,
  AnyPublicKey,
  ChainId,
  Deserializer,
  Ed25519Account,
  EntryFunction,
  FeePayerRawTransaction,
  MultiKey,
  RawTransaction,
  SigningScheme,
  SigningSchemeInput,
  SimpleTransaction,
  TransactionPayloadEntryFunction,
  U64
} from '@aptos-labs/ts-sdk';
import {
  deserializeSignAndSubmitTransactionRequestArgs,
  serializeSignAndSubmitTransactionRequestArgs
} from '@aptos-labs/wallet-api';
import { AccountInfo } from '@aptos-labs/wallet-standard';
import MockPetraWalletAccount from './injection/MockPetraWalletAccount';

const TEST_MNEMONIC =
  'shoot island position soft burden budget tooth cruel issue economy destroy above';
const TEST_DERIVATION_PATH = "m/44'/637'/0'/0'/0'";
const EXPECTED_DERIVED_ADDRESS =
  '0x615700dfe38d7d9d81e8a7e812039a33fcbd5348d09c6bbcda4459c68d74764a';

function createDummyRawTransaction(sender: AccountAddress): RawTransaction {
  const payload = new TransactionPayloadEntryFunction(
    EntryFunction.build(
      '0x1::aptos_account',
      'transfer',
      [],
      [sender, new U64(1n)]
    )
  );
  return new RawTransaction(
    sender,
    0n,
    payload,
    2000n,
    100n,
    1700000000n,
    new ChainId(2)
  );
}

describe('ML-DSA-44 compatibility', () => {
  it('derives the canonical SingleKey address and round-trips AccountInfo via wallet-standard', () => {
    const account = Account.fromDerivationPath({
      scheme: SigningSchemeInput.MlDsa44,
      path: TEST_DERIVATION_PATH,
      mnemonic: TEST_MNEMONIC
    });

    expect(account.accountAddress.toStringLong()).toBe(
      EXPECTED_DERIVED_ADDRESS
    );
    expect(account.publicKey).toBeInstanceOf(AnyPublicKey);

    const accountInfo = new AccountInfo({
      address: account.accountAddress,
      publicKey: account.publicKey
    });
    const deserialized = AccountInfo.deserialize(
      new Deserializer(accountInfo.bcsToBytes())
    );

    expect(deserialized.address.equals(account.accountAddress)).toBe(true);
    expect(deserialized.publicKey.bcsToHex().toString()).toBe(
      account.publicKey.bcsToHex().toString()
    );

    const walletAccount = new MockPetraWalletAccount(deserialized);
    expect(walletAccount.signingScheme).toBe(SigningScheme.SingleKey);
  });

  it('round-trips hybrid Ed25519 + ML-DSA-44 MultiKey AccountInfo and resolves MultiKey signingScheme', () => {
    const ed25519 = Ed25519Account.generate();
    const mldsa = Account.generate({ scheme: SigningSchemeInput.MlDsa44 });
    const multiKey = new MultiKey({
      publicKeys: [ed25519.publicKey, mldsa.publicKey],
      signaturesRequired: 2
    });
    const address = multiKey.authKey().derivedAddress();

    const accountInfo = new AccountInfo({
      address,
      publicKey: multiKey
    });
    const deserialized = AccountInfo.deserialize(
      new Deserializer(accountInfo.bcsToBytes())
    );

    expect(deserialized.address.equals(address)).toBe(true);
    expect(deserialized.publicKey).toBeInstanceOf(MultiKey);
    expect(deserialized.publicKey.bcsToHex().toString()).toBe(
      multiKey.bcsToHex().toString()
    );

    const walletAccount = new MockPetraWalletAccount(deserialized);
    expect(walletAccount.signingScheme).toBe(SigningScheme.MultiKey);
  });

  it('round-trips an ML-DSA-44 feePayerAuthenticator through wallet-api serialization', () => {
    const sender = Ed25519Account.generate();
    const feePayer = Account.generate({ scheme: SigningSchemeInput.MlDsa44 });
    const innerRawTxn = createDummyRawTransaction(sender.accountAddress);
    const rawTxn = new FeePayerRawTransaction(
      innerRawTxn,
      [],
      feePayer.accountAddress
    );
    const feePayerAuthenticator = feePayer.signTransactionWithAuthenticator(
      new SimpleTransaction(innerRawTxn, feePayer.accountAddress)
    );

    const serialized = serializeSignAndSubmitTransactionRequestArgs({
      rawTxn,
      feePayerAuthenticator
    });
    const deserialized =
      deserializeSignAndSubmitTransactionRequestArgs(serialized);

    expect('feePayerAuthenticator' in deserialized).toBe(true);
    if ('feePayerAuthenticator' in deserialized) {
      expect(deserialized.feePayerAuthenticator).toBeInstanceOf(
        AccountAuthenticatorSingleKey
      );
      expect(deserialized.feePayerAuthenticator.bcsToHex().toString()).toBe(
        feePayerAuthenticator.bcsToHex().toString()
      );
    }
  });
});
