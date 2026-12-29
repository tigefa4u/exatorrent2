package core

import (
	"encoding/hex"
	"errors"
	"strings"

	"github.com/btcsuite/btcd/btcec/v2/schnorr"
)

const bech32Charset = "qpzry9x8gf2tvdw0s3jn54khce6mua7l"

func decodeNostrPubKey(value string) (string, error) {
	value = strings.TrimSpace(value)
	if len(value) == 64 {
		if _, err := hex.DecodeString(value); err == nil {
			return strings.ToLower(value), nil
		}
	}
	hrp, data, err := bech32Decode(value)
	if err != nil || hrp != "npub" {
		return "", errors.New("invalid nostr public key")
	}
	decoded, err := convertBits(data, 5, 8, false)
	if err != nil || len(decoded) != 32 {
		return "", errors.New("invalid nostr public key")
	}
	// Validate the x-only public key.
	if _, err := schnorr.ParsePubKey(decoded); err != nil {
		return "", errors.New("invalid nostr public key")
	}
	return hex.EncodeToString(decoded), nil
}

func isNostrAdminIdentity(value string) bool {
	value = strings.TrimSpace(value)
	if strings.HasPrefix(strings.ToLower(value), "npub1") {
		return true
	}
	if len(value) != 64 {
		return false
	}
	_, err := hex.DecodeString(value)
	return err == nil
}

func bech32Decode(value string) (string, []byte, error) {
	if len(value) < 8 {
		return "", nil, errors.New("bech32 string too short")
	}
	if strings.ToLower(value) != value && strings.ToUpper(value) != value {
		return "", nil, errors.New("mixed-case bech32 string")
	}
	value = strings.ToLower(value)
	separator := strings.LastIndexByte(value, '1')
	if separator < 1 || separator+7 > len(value) {
		return "", nil, errors.New("invalid bech32 separator")
	}
	hrp := value[:separator]
	for i := 0; i < len(hrp); i++ {
		if hrp[i] < 33 || hrp[i] > 126 {
			return "", nil, errors.New("invalid bech32 prefix")
		}
	}
	data := make([]byte, 0, len(value)-separator-1)
	for i := separator + 1; i < len(value); i++ {
		index := strings.IndexByte(bech32Charset, value[i])
		if index < 0 {
			return "", nil, errors.New("invalid bech32 character")
		}
		data = append(data, byte(index))
	}
	if !bech32VerifyChecksum(hrp, data) {
		return "", nil, errors.New("invalid bech32 checksum")
	}
	return hrp, data[:len(data)-6], nil
}

func bech32VerifyChecksum(hrp string, data []byte) bool {
	values := append(bech32HRPExpand(hrp), data...)
	return bech32Polymod(values) == 1
}

func bech32HRPExpand(hrp string) []byte {
	ret := make([]byte, 0, len(hrp)*2+1)
	for i := 0; i < len(hrp); i++ {
		ret = append(ret, hrp[i]>>5)
	}
	ret = append(ret, 0)
	for i := 0; i < len(hrp); i++ {
		ret = append(ret, hrp[i]&31)
	}
	return ret
}

func bech32Polymod(values []byte) uint32 {
	const (
		generator0 = 0x3b6a57b2
		generator1 = 0x26508e6d
		generator2 = 0x1ea119fa
		generator3 = 0x3d4233dd
		generator4 = 0x2a1462b3
	)
	chk := uint32(1)
	for _, value := range values {
		top := chk >> 25
		chk = (chk&0x1ffffff)<<5 ^ uint32(value)
		if (top>>0)&1 == 1 {
			chk ^= generator0
		}
		if (top>>1)&1 == 1 {
			chk ^= generator1
		}
		if (top>>2)&1 == 1 {
			chk ^= generator2
		}
		if (top>>3)&1 == 1 {
			chk ^= generator3
		}
		if (top>>4)&1 == 1 {
			chk ^= generator4
		}
	}
	return chk
}

func convertBits(data []byte, fromBits, toBits uint, pad bool) ([]byte, error) {
	var acc uint32
	var bits uint
	maxValue := uint32(1<<toBits) - 1
	ret := make([]byte, 0, len(data)*int(fromBits)/int(toBits)+1)
	for _, value := range data {
		if uint32(value)>>fromBits != 0 {
			return nil, errors.New("invalid bit group")
		}
		acc = (acc << fromBits) | uint32(value)
		bits += fromBits
		for bits >= toBits {
			bits -= toBits
			ret = append(ret, byte((acc>>bits)&maxValue))
		}
	}
	if pad {
		if bits > 0 {
			ret = append(ret, byte((acc<<(toBits-bits))&maxValue))
		}
	} else if bits >= fromBits || ((acc<<(toBits-bits))&maxValue) != 0 {
		return nil, errors.New("invalid padding")
	}
	return ret, nil
}
