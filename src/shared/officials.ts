export type AuthorPackage = { repo: string; file: RegExp; key: string };
export type Official = { name: string; publisher: string; site: string; code: string; package?: AuthorPackage };

export const officials: Record<string, Official> = {
  nngceckbapebfimnlniiiahkandclblb: {
    name: 'Bitwarden',
    publisher: 'Bitwarden Inc.',
    site: 'https://bitwarden.com/download/',
    code: 'https://github.com/bitwarden/clients',
    package: { repo: 'bitwarden/clients', file: /^bit-dist-chrome-[\d.]+\.zip$/, key: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAmqKbvreshyXRuN2gikeR1idqR6KL0Di89JZcMyD4bjJRZVmQO7aznSGSALIHzSAUGYocUYBNDOP5QAhImxXyQ1qG8+goXs93v9GzrNJETdVuCEhqBggC4/DFabryJZDiKvZ2Jl0DM7MsWdoybZPwrj70V3aJ/nVNOMkf868scNTMliwitCqqjT5baTANsG0DkZWQExD4lSXzSZHH9MEO8q0iZ7RRlNuGRBAkZgNV8FwZRsPKm/rwQ9dy3VpgLcmLp5GiMt+kAEncqKAkuRYnhVXXBsKqIyYTMjHSLkLnpfFySyOPLBdS617i/PGNiP/MT6Xy6z//v5NozUgaAZ4gJQIDAQAB' },
  },
  ghmbeldphafepmbegfdlkpapadhbakde: {
    name: 'Proton Pass',
    publisher: 'Proton AG',
    site: 'https://proton.me/pass/download',
    code: 'https://github.com/ProtonMail/WebClients',
  },
  eimadpbcbfnmbkopoojfekhnkhdbieeh: {
    name: 'Dark Reader',
    publisher: 'Alexander Shutau',
    site: 'https://darkreader.org/',
    code: 'https://github.com/darkreader/darkreader',
    package: { repo: 'darkreader/darkreader', file: /^darkreader-chrome-mv3\.zip$/, key: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqBY2tfTtJYiVMirbII2r3WofqCDaxS2zwPddSsgxUWKRm/MW/ymL2ZaP24MmwnegGIoxHkBVyi4cps4/q76c98ViyijoQvdJjAv3ZtUOwbWlYnZ5pU6gPCeZrScHxoTJdxxJJ30DZpMc6qsc3yJVQJlABG2FQFPrhPEGFLP9sCq/M7pY1xH++KsG+jYLB6cU3ItvZ4zntUXRwG2ZBx+XZelsd6FdkVXbDXj/47TNk2Qq8PAqyiK45GgQ+KJjuISAo89ip1xI4tONLCjSHPinD3nz6HiMikQzwn4L8SsB4Wy7rBhMhPRGIWbwHed+L+W3LXhB05Lhwk0YxuOb7QNWRQIDAQAB' },
  },
  mnjggcdmjocbbbhaepdhchncahnbgone: {
    name: 'SponsorBlock',
    publisher: 'Ajay Ramachandran',
    site: 'https://sponsor.ajay.app/',
    code: 'https://github.com/ajayyy/SponsorBlock',
    package: { repo: 'ajayyy/SponsorBlock', file: /^ChromeExtension\.zip$/, key: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAjc1iNthsC5JkHtm2GbB4mri2L7XOKyt6XTPg0ajyxKCcveSCZadWIQNY/K1YgrBYJoC8vkbv0dDNi9Zbgn29AsxODJWsqKkUN7q/n0rlFvzWQuDYG1IR6UUBCuMCEL8mxKCkJoz3ORZWmgAhAU8G0LEwtCaakrYvvPRpV/e/NytYMnuSeq63LUGxWB4/YhKFNCjoldqy1dpz8HfMQvqKaX5F7WeQjj1nlvtNGU21uP0FkIDY8+Hj8/cZVIb2a4dijb8HCIg/L4YHdn5GnTDoHaZ7UVM9Fvfa8uNdxbp+POQ4XztTWm4fXea0SU395ee171/CBOP7pp2UgnSrMu+VxwIDAQAB' },
  },
  clngdbkpkpeebahjckkjfobafhncgmne: {
    name: 'Stylus',
    publisher: 'openstyles',
    site: 'https://add0n.com/stylus.html',
    code: 'https://github.com/openstyles/stylus',
    package: { repo: 'openstyles/stylus', file: /^stylus-chrome-mv3-v[\d.]+-id\.zip$/, key: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA2ypG+Z/beZtoYrxxwXYhMwQiAiwRVnSHqdpOSzJdjsXVWdvJjlgEuZcU8kte75w58P45LsRUrwvU6N9x12S6eW84KNEBC8rlZj0RGNoxuhSAcdxneYzjJ9tBkZKOidVedYHHsi3LeaXiLuTNTBR+2lf3uCNcP0ebaFML9uDLdYTGEW4eL3hnEKYPSmT1/xkh4bSGTToCg4YNuWWWoTA0beEOpBWYkPVMarLDQgPzMN5Byu5w3lOS2zL0PPJcmdyk3ez/ZsB4PZKU+h17fVA6+YTvUfxUqLde5i2RiuZhEb6Coo5/W90ZW1yCDC9osjWrxMGYeUMQWHPIgFtDhk4K6QIDAQAB' },
  },
  gebbhagfogifgggkldgodflihgfeippi: {
    name: 'Return YouTube Dislike',
    publisher: 'Anarios',
    site: 'https://returnyoutubedislike.com/',
    code: 'https://github.com/Anarios/return-youtube-dislike',
    package: { repo: 'Anarios/return-youtube-dislike', file: /^return-youtube-dislike-chrome-[\d.]+\.zip$/, key: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAiHSM4q3Ti5gb2j6lfOwlNvrl0IGtIVOdZZNckjd15gAZh5oo9BfO1QwqJQD39KdiyELCfTduxcDeQM5RLZ6V59iK5Lt04edFS6hF7gYrB5TMQ7pgFLetT4EUgZusu9PgApU11ZWrS+VfL/2XIcIGMdpBQ1rq7X6s7ffWoQzQiQhjZUoNaCMvyI0iCEH7RS4qylV5el80kH6RyUXCDFoo1zr06BiZOj65fALgbUmiz1RstI5/bsCgA44DHXonA7d/dvc5jWvXEuZdNWvuvYdpPPxGebSEktn0+waI+VXV5vggsTfILerIsKNb6rwTlujB6Ke98cKhIF3wGqUuvwdV6wIDAQAB' },
  },
};
