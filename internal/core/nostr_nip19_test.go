package core

import "testing"

func TestDecodeNostrPubKey(t *testing.T) {
	const npub = "npub1mazv30wv7ps559ldtcucjghjxfu8wmma2xfy22dl4y5zcaxehe8qjpgyh3"
	const hexPubkey = "df44c8bdccf0614a17ed5e398922f23278776f7d51924529bfa9282c74d9be4e"

	decoded, err := decodeNostrPubKey(npub)
	if err != nil {
		t.Fatal(err)
	}
	if decoded != hexPubkey {
		t.Fatalf("decodeNostrPubKey() = %q, want %q", decoded, hexPubkey)
	}
	decoded, err = decodeNostrPubKey(hexPubkey)
	if err != nil {
		t.Fatal(err)
	}
	if decoded != hexPubkey {
		t.Fatalf("decodeNostrPubKey(hex) = %q, want %q", decoded, hexPubkey)
	}
	if !isNostrAdminIdentity(npub) || !isNostrAdminIdentity(hexPubkey) {
		t.Fatal("expected npub and hex pubkey to be recognized as Nostr admin identities")
	}
	if _, err := decodeNostrPubKey("npub1invalid"); err == nil {
		t.Fatal("invalid npub was accepted")
	}
}
