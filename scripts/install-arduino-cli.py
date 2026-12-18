"""Downloads Arduino CLI into .tools/arduino-cli for this checkout only (no admin rights, nothing system-wide).

Run by scripts/run-local.mjs with the backend's Python. The version and checksums are pinned, the same release
backend/Dockerfile bundles, and the download is refused if its SHA-256 differs.
"""
import hashlib
import io
import pathlib
import platform
import sys
import tarfile
import urllib.request
import zipfile

VERSION = '1.5.1'
# From https://github.com/arduino/arduino-cli/releases/download/v1.5.1/1.5.1-checksums.txt
ASSETS = {
    ('Linux', 'x86_64'): ('Linux_64bit.tar.gz', '28a8e119c498a25607821c36cb2dc49e8463941b261a0d99091baa7bc692dd2b'),
    ('Linux', 'aarch64'): ('Linux_ARM64.tar.gz', '1e69e077479f300614d4551334e0a33f08ee40b04315d83b8e7e0e94f0d0ee62'),
    ('Linux', 'arm64'): ('Linux_ARM64.tar.gz', '1e69e077479f300614d4551334e0a33f08ee40b04315d83b8e7e0e94f0d0ee62'),
    ('Linux', 'armv7l'): ('Linux_ARMv7.tar.gz', '890af36e9873606e4dfa743534846186621b9f3a339175ea3ec481adecf07143'),
    ('Linux', 'armv6l'): ('Linux_ARMv6.tar.gz', '168aa0c632d7079fea0ccd30b3f1e928e89e2f59a339404f1d2f4a07ed6cc566'),
    ('Darwin', 'x86_64'): ('macOS_64bit.tar.gz', 'c982e940027996bea9901050e95fae99c59c1dcfee54beedecaf28141e7bf2e7'),
    ('Darwin', 'arm64'): ('macOS_ARM64.tar.gz', 'cb952e8c1621c95ef5f1d17831c945e3d0ec5973f89c557a7ec8feb9c4f7d4c9'),
    # Windows on Arm runs the x64 build.
    ('Windows', 'amd64'): ('Windows_64bit.zip', 'fabe42e0eb04d00e776a66178299ff95a46c623dbc260f997e58fd514853dd40'),
    ('Windows', 'arm64'): ('Windows_64bit.zip', 'fabe42e0eb04d00e776a66178299ff95a46c623dbc260f997e58fd514853dd40'),
}


def main() -> int:
    key = (platform.system(), platform.machine().lower())
    if key not in ASSETS:
        print(f'No Arduino CLI {VERSION} download for {key[0]} {key[1]}. Install it yourself: https://docs.arduino.cc/arduino-cli/installation/')
        return 1
    asset, expected = ASSETS[key]
    url = f'https://github.com/arduino/arduino-cli/releases/download/v{VERSION}/arduino-cli_{VERSION}_{asset}'
    print(f'Downloading Arduino CLI {VERSION} ({asset})')
    try:
        data = urllib.request.urlopen(url, timeout=300).read()
    except OSError as error:
        print(f'Could not download Arduino CLI: {error}')
        return 1
    if hashlib.sha256(data).hexdigest() != expected:
        print('The Arduino CLI download did not match its published checksum, so it was not installed.')
        return 1
    target = pathlib.Path(__file__).resolve().parent.parent / '.tools' / 'arduino-cli'
    target.mkdir(parents=True, exist_ok=True)
    name = 'arduino-cli.exe' if key[0] == 'Windows' else 'arduino-cli'
    # Only the program and its licence are taken from the archive, by name, so no path in it is trusted.
    if asset.endswith('.zip'):
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            binary, licence = archive.read(name), archive.read('LICENSE.txt')
    else:
        with tarfile.open(fileobj=io.BytesIO(data)) as archive:
            binary, licence = archive.extractfile(name).read(), archive.extractfile('LICENSE.txt').read()
    (target / name).write_bytes(binary)
    (target / name).chmod(0o755)
    (target / 'LICENSE.txt').write_bytes(licence)
    (target / 'SOURCE').write_text(f'Arduino CLI {VERSION}: https://github.com/arduino/arduino-cli/tree/v{VERSION}\n')
    print(f'Installed Arduino CLI {VERSION} in .tools/arduino-cli')
    return 0


if __name__ == '__main__':
    sys.exit(main())
