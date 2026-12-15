const METEOBLUE_BASE_CONFIG = {
  baseUrl: 'https://www.meteoblue.com/es/tiempo/widget/meteogram/',
  params: 'geoloc=fixed&temperature_units=CELSIUS&windspeed_units=KILOMETER_PER_HOUR&precipitation_units=MILLIMETER&forecast_days=4&layout=dark&autowidth=auto',
  userKey: '189c3b07dfa25fd3'
};

const METEOBLUE_LOCATIONS = [
  {id: 'barcelona', name: 'Barcelona', group: 'Barcelona', lat: 41.3969598, lon: 2.1649633, slug: 'barcelona_espa%c3%b1a_3128760', embedKey: 'd992474485304dae', sig: '1d1caa6250fb98036cb5ad4a91e73327fda5ccda74cebc7ab4ddfc20ec5c0219'},
  {id: 'granollers', name: 'Granollers', group: 'Barcelona', lat: 41.60619270000001, lon: 2.2870889, slug: 'granollers_espa%c3%b1a_3121145', embedKey: '2c1d57823863f1e8', sig: 'ad2ebac39ce656111a1f7cdeff366923b6faafdb94d833f8222af115c2ab8517'},
  {id: 'vic', name: 'Vic', group: 'Barcelona', lat: 41.9304097, lon: 2.2530674, slug: 'vic_espa%c3%b1a_3106050', embedKey: '21374edeb4144e86', sig: '2d495444c7934633e795dd50ba048b53f65dc4613228fe9a6855f7b246537717'},
  {id: 'viladrau', name: 'Viladrau', group: 'Barcelona', lat: 41.8483, lon: 2.3907, slug: 'viladrau_espa%c3%b1a_3105923', embedKey: '71a32e7046cf6106', sig: 'daebef9f897c0ccbc30a391212c8f54dfdd3b68d9a28da1b10dbb8e4187f859f'},
  {id: 'sant-celoni', name: 'Sant Celoni', group: 'Barcelona', lat: 41.6903, lon: 2.4915, slug: 'sant-celoni_espa%c3%b1a_3110813', embedKey: '91bf561cab96f9db', sig: '7c1b802358e653445623410dd0a850855525188b17f7c86283f46e4758c167c5'},
  {id: 'ripollet', name: 'Ripollet', group: 'Barcelona', lat: 41.4969694, lon: 2.1533426, slug: 'ripollet_espa%c3%b1a_3111605', embedKey: '77dccefb4e8ff9b0', sig: '7056fd5f89db10d1bc793a66c8ab4d3d96ea61f6686a8e508a80064e9bc65ff5'},
  {id: 'sant-cugat', name: 'Sant Cugat del Vallès', group: 'Barcelona', lat: 41.4720702, lon: 2.0865154, slug: 'sant-cugat-del-vall%c3%a8s_espa%c3%b1a_3110718', embedKey: 'ae51f82d47903a8b', sig: '449655a029f59b6700ff1a842493530d79cbfa181841636ad560c65bd505b579'},
  {id: 'manresa', name: 'Manresa', group: 'Barcelona', lat: 41.7297841, lon: 1.8225882, slug: 'manresa_espa%c3%b1a_3117533', embedKey: 'ef1e442cab9f84f2', sig: '05e95cfb5b7a5218008c0091feaf487a192c2233eb950c564fa6bfad7a549a0b'},
  {id: 'terrassa', name: 'Terrassa', group: 'Barcelona', lat: 41.563, lon: 2.0089, slug: 'terrassa_espa%c3%b1a_3108286', embedKey: '99fe96f1aebe0319', sig: '74f2f79931fcd113330aee6719f34d50f62ab6edb8f7bfbbac19ce315a08feb6'},
  {id: 'igualada', name: 'Igualada', group: 'Barcelona', lat: 41.5847817, lon: 1.6226538, slug: 'igualada_espa%c3%b1a_3120431', embedKey: '7bae41b5858d67d2', sig: '12680d8603b28a252a3ec0077e630ff8c24cf805c606e28221de15ba03a6b4f1'},
  {id: 'mataro', name: 'Mataró', group: 'Barcelona', lat: 41.5381124, lon: 2.4447406, slug: 'matar%c3%b3_espa%c3%b1a_3117164', embedKey: 'e654da9dc51445f2', sig: 'f2d51f06d665b5dd34a739df83148767bd169af813f0f02e98e1cf752326ed2b'},
  {id: 'vilanova-geltru', name: 'Vilanova i la Geltrú', group: 'Barcelona', lat: 41.2151504, lon: 1.727446, slug: 'vilanova-i-la-geltr%c3%ba_espa%c3%b1a_3105184', embedKey: 'bbee2b958a80f03a', sig: '52cfd5b1749d9c980de7b255a04b563be73f3b9d79b1ba8fde1be4ee46b72fb5'},
  {id: 'berga', name: 'Berga', group: 'Barcelona', lat: 42.1012097, lon: 1.8439438, slug: 'berga_espa%c3%b1a_3128201', embedKey: '540d9dedf6ede472', sig: 'b627a7f6df65942d7e85607a8c952e64c3a799f646890aeda141f0d3b87ca51f'},


  {id: 'girona', name: 'Girona', group: 'Girona', lat: 41.9794, lon: 2.8214, slug: 'girona_espa%c3%b1a_3121456', embedKey: '76ac4cb8d29c4927', sig: 'e9f97b9c9fd25a85892dcbbc8eb0837bd6667b6dce7ed59aa01749da7475461b'},
  {id: 'aeropuerto-girona', name: 'Aeroport de Girona - Costa Brava', group: 'Girona', lat: 41.9026788, lon: 2.7632421, slug: 'aeropuerto-de-gerona_espa%c3%b1a_6299335', embedKey: 'ff2a0bcb0a36e0a3', sig: 'a7e4fac2fe1518cb898ec727eb93c03540ba8cf394956d2fa5c26cc96d7156d4'},
  {id: 'llagostera', name: 'Llagostera', group: 'Girona', lat: 41.8259981, lon: 2.8946043, slug: 'llagostera_espa%c3%b1a_3118340', embedKey: 'c534bc852565f2b3', sig: '77c04db54d6211222a005fd7e8ecfb7a2f694329358f786d1229c4229ba8c247'},
  {id: 'cassa-selva', name: 'Cassà de la Selva', group: 'Girona', lat: 41.8889807, lon: 2.875746, slug: 'cass%c3%a0-de-la-selva_espa%c3%b1a_3125991', embedKey: 'c368a96a1ff4e226', sig: '6820e8c944a76094c25933a41d78ce579456c100eaf8c71a26166e5a08e7f9ff'},
  {id: 'sant-feliu-guixols', name: 'Sant Feliu de Guíxols', group: 'Girona', lat: 41.7806, lon: 3.0278, slug: 'sant-feliu-de-gu%c3%adxols_espa%c3%b1a_3110643', embedKey: '1a2bcda7c2714ab6', sig: '729c691db3d88b386ba0a3a3f20e035200c7b95f55e9ca9e5b91075ea339f0fa'},
  {id: 'sant-antoni-calonge', name: 'Sant Antoni de Calonge', group: 'Girona', lat: 41.8464, lon: 3.0989, slug: 'sant-antoni-de-calonge_espa%c3%b1a_3110854', embedKey: '765c6f89dc1b4ac5', sig: 'd06c57dd6a532bf5dd23c85eefa73e86c3a77bee3043ffa835ee62775327e75c'},
  {id: 'platja-aro', name: "Platja d'Aro", group: 'Girona', lat: 41.8179488, lon: 3.0668559, slug: 'platja-d%27aro_espa%c3%b1a_3113326', embedKey: '23734366205b5949', sig: 'e479951ab72348cf655ac2bfd5dba3c42cf10da434a3f6f38144fcc4b1721947'},
  {id: 'tossa-mar', name: 'Tossa de Mar', group: 'Girona', lat: 41.72, lon: 2.9318, slug: 'tossa-de-mar_espa%c3%b1a_3107661', embedKey: 'b5ebf7c924f15472', sig: '1acd0292a717909effdba7a03281c20ed7867d5b981fe39084397a9f30abdea6'},
  {id: 'lloret-mar', name: 'Lloret de Mar', group: 'Girona', lat: 41.6999471, lon: 2.8398821, slug: 'lloret-de-mar_espa%c3%b1a_3118212', embedKey: '0481b87919297d8d', sig: 'dea0e7e18d441400812a748767399ab2e41d71116b378554661c5674486d09ef'},

  {id: 'estartit', name: 'Estartit', group: 'Girona', lat: 42.052839, lon: 3.197096, slug: 'l%27estartit_espa%c3%b1a_3122776', embedKey: 'f7f7885efa4b154b', sig: 'd24db2dad93f44e0ae302d9d53dffa7f1827722e1757b5128d7ec7d0032d8520'},

  {id: 'banyoles', name: 'Banyoles', group: 'Girona', lat: 42.117997, lon: 2.7637455, slug: 'banyoles_espa%c3%b1a_3128885', embedKey: 'f079b6a61b13fd33', sig: '86ac4d1e00b53852a63ab3005d67ea9954ae6ce7a34c166cb5ef6b48683df754'},
  {id: 'figueres', name: 'Figueres', group: 'Girona', lat: 42.2654818, lon: 2.9579232, slug: 'figueres_espa%c3%b1a_3122453', embedKey: 'f4ece8287a88c9cd', sig: '9cbc1d58e7685c04422a9ff5c046f40b34f9c0c89b979976b78950836bbefc4d'},
  {id: 'olot', name: 'Olot', group: 'Girona', lat: 42.18086700000001, lon: 2.4891623, slug: 'olot_espa%c3%b1a_3115093', embedKey: '465c9f0c58e73455', sig: '2d6a5f7a528b77ee063f9b0e72365faa64fa7f4e89b7ba13a5a17d460d3e0d36'},
  {id: 'ripoll', name: 'Ripoll', group: 'Girona', lat: 42.1994589, lon: 2.1907618, slug: 'ripoll_espa%c3%b1a_3111607', embedKey: 'dd3d9c5d98abf4eb', sig: '863fcca4198f22d21871352d7f47afe899279e4c15b4c05c5f070fdae303bd04'},
  {id: 'ribes-freser', name: 'Ribes de Freser', group: 'Girona', lat: 42.3057487, lon: 2.1683571, slug: 'ribes-de-freser_espa%c3%b1a_3111825', embedKey: '9687a0107a59f0b7', sig: 'e494ec2b2e8bd4de4d566c40810316ce52d7604c557b51c7fe304a219e299cf6'},
  {id: 'vall-nuria', name: 'Vall de Núria', group: 'Girona', lat: 42.4001488, lon: 2.1499704, slug: 'vall-de-n%c3%baria_espa%c3%b1a_10859332', embedKey: '50d1df5f0221941e', sig: 'c90a1f82e8e87302b8112015985baf45ba6f9adcdfee7236a062e004e22e58ce'},
  {id: 'la-molina', name: 'La Molina', group: 'Girona', lat: 42.3404543, lon: 1.9499993, slug: 'la-molina_espa%c3%b1a_6424322', embedKey: '3b9c0914b9ddb655', sig: '80adfa7cb1acd43f8a22c46cff3f364253cb7fd9e6207c704aa9acc8bd083eba'},

  {id: 'aeropuerto-lleida', name: 'Aeroport de Lleida - Alguaire', group: 'Lleida', lat: 41.7284702, lon: 0.5434913, slug: 'aeropuerto-de-lleida-alguaire_espa%c3%b1a_8198732', embedKey: '4ff130e1bd9da94b', sig: 'b9ca1bc9935e36d7a944a998a33c20fa18b06fd50072e6701edae942e31a7231'},
  {id: 'aeropuerto-andorra-seu', name: 'Aeroport d’Andorra - La Seu d’Urgell', group: 'Lleida', lat: 42.33772150000001, lon: 1.4059228, slug: 'aeropuerto-de-andorra-la-seu_espa%c3%b1a_7668307', embedKey: 'b39d00a29a8eb982', sig: '73c1bcb7c48eea9dc23b7bd8f24f9d9881c7d3e10f19fa883b3ef9b153ff156b'},
  {id: 'solsona', name: 'Solsona', group: 'Lleida', lat: 41.9932468, lon: 1.5156685, slug: 'solsona_espa%c3%b1a_3108747', embedKey: 'b5dbb3c7c02264e2', sig: '49827cba05316bfac806f55233c949cf9fd2477d4848076a25beecb01a3b227a'},
  {id: 'tarrega', name: 'Tàrrega', group: 'Lleida', lat: 41.6480797, lon: 1.1409432, slug: 't%c3%a0rrega_espa%c3%b1a_3108285', embedKey: 'ca14d35e1f62581b', sig: '3c0f9b252c719e7b27d32bbbb157bbdbd58b9d43c5e99605e257f8cee27fd176'},
  {id: 'les-borges-blanques', name: 'Les Borges Blanques', group: 'Lleida', lat: 41.5226, lon: 0.8683, slug: 'les-borges-blanques_espa%c3%b1a_6358814', embedKey: '0a08b2eac62d44b5', sig: 'ccf20f1080373912ae8e463ec152c2cdfcea504b7357fb0d655c5c0b22054593'},
  {id: 'balaguer', name: 'Balaguer', group: 'Lleida', lat: 41.7919281, lon: 0.8060409, slug: 'balaguer_espa%c3%b1a_3128978', embedKey: 'cd333990ec98356e', sig: '97f3cb790023b986e10b230d20b7ce349a4debe591c4e628be2639f1af0b841c'},
  {id: 'ager', name: 'Àger', group: 'Lleida', lat: 42.0007934, lon: 0.7610053, slug: '%c3%80ger_espa%c3%b1a_3130920', embedKey: '3e2397a7d77b92fd', sig: 'ccd4b043e29aad362122a196c498a21c5241870296cd8d9c95c236d8c5242b90'},
  {id: 'tremp', name: 'Tremp', group: 'Lleida', lat: 42.1669147, lon: 0.8949296, slug: 'tremp_espa%c3%b1a_3107519', embedKey: '757991b2f540247c', sig: '53558d32a32b8f1e06df883e4f4932e384b3a0c3da582b5f8e8327e50f6a88fb'},
  {id: 'vielha', name: 'Vielha e Mijaran', group: 'Lleida', lat: 42.7030895, lon: 0.7933771, slug: 'vielha_espa%c3%b1a_3105994', embedKey: '880bab357aebcde3', sig: '6d1839a2d3ee95714265e6cfa0b80e4007b858d7d2ff122393686bf1803f5e1d'},

  {id: 'aeropuerto-reus', name: 'Aeroport de Reus', group: 'Tarragona', lat: 41.1483005, lon: 1.1683053, slug: 'aeropuerto-de-reus_espa%c3%b1a_6299352', embedKey: 'e18be3a7eac4d760', sig: '9c3b13605d903f659928f0229e68b065bead5bf908c644a3cfc21c9e406566e7'},
  {id: 'montblanc', name: 'Montblanc', group: 'Tarragona', lat: 41.3763, lon: 1.1613, slug: 'montblanc_espa%c3%b1a_3116411', embedKey: 'e4513555d74e5f5a', sig: '8fb0a457f2e23d948e9b447f0e72bda5c4be5005712aa1c8cb1e58f85672d32d'},
  {id: 'tivissa', name: 'Tivissa', group: 'Tarragona', lat: 41.04141606571506, lon: 0.7336400283131539, slug: 'tivissa_espa%c3%b1a_3108057', embedKey: '075369e68ca5d6ea', sig: 'b922c1b97874aed22f3ea7223980e76ed4dc57282d15ac24a50c071b3f1889d5'},
  {id: 'ametlla-mar', name: "l'Ametlla de Mar", group: 'Tarragona', lat: 40.8827, lon: 0.801, slug: 'l%27ametlla-de-mar_espa%c3%b1a_3120004', embedKey: 'eec8ea278a036063', sig: 'fc81a020b5168e0efdabfeb013c12cd343e0f89df926186e7065e0d51ccd1b24'},
  {id: 'amposta', name: 'Amposta', group: 'Tarragona', lat: 40.7062754, lon: 0.5786279, slug: 'amposta_espa%c3%b1a_3130131', embedKey: 'f005f42db48d485a', sig: '1caa1b57e7da3574babb1988174367cfc3d2a922a0e41c97ac7ce7140691cd2d'},
  {id: 'comarruga', name: 'Coma-ruga', group: 'Tarragona', lat: 41.1819, lon: 1.5324, slug: 'coma-ruga_espa%c3%b1a_6424323', embedKey: '56e146aa92e6da70', sig: '39e27e5788208f50bd16c3ce47953bc4acc6f7a2f604ef9b5b6dc2703c19601b'},

  {id: 'aeropuerto-palma', name: 'Aeroport de Palma - Son Sant Joan', group: 'Baleares', lat: 39.5505444, lon: 2.7339503, slug: 'aeropuerto-de-palma_espa%c3%b1a_6299349', embedKey: '904899c680b24aac', sig: 'fbeafb54aa15e184ca96bfc8a7273e88d31ce26cf30d00a33c1d9dea2ecb0a21'},
  {id: 'aeropuerto-ibiza', name: 'Aeroport d’Eivissa', group: 'Baleares', lat: 38.8739301, lon: 1.3722454, slug: 'aeropuerto-de-ibiza_espa%c3%b1a_6299339', embedKey: '6f1a2113101badcb', sig: '0e076d67cf043ed4e76afb64f05d144983e37843d11bf8eed4eb86fb355f51df'},
  {id: 'aeropuerto-menorca', name: 'Aeroport de Menorca', group: 'Baleares', lat: 39.8633392, lon: 4.2211303, slug: 'aeropuerto-de-menorca---mah%c3%b3n_espa%c3%b1a_6299347', embedKey: 'e0be4b2d7e45773a', sig: 'd1b7d509fe0b9fb86775e69f3517377afc43fe28cd56096929e11744b9f6f523'},

  {id: 'aeropuerto-valencia', name: 'Aeroport de València', group: 'Comunitat Valenciana', lat: 39.4880129, lon: -0.4809144, slug: 'aeropuerto-de-valencia_espa%c3%b1a_6299357', embedKey: 'a9bab04d2ff3dacf', sig: 'cb2250b2d991f0f309e58dd35762d4a97099326b35501b9280b51eaa6b2e7a83'},
  {id: 'aeropuerto-castellon', name: 'Aeroport de Castelló - Costa Azahar', group: 'Comunitat Valenciana', lat: 40.2053538, lon: 0.0669268, slug: 'aeropuerto-de-castell%c3%b3n-costa-azahar_espa%c3%b1a_8260997', embedKey: 'fba491a1e18fa2d6', sig: 'f8db69eb1935514588a0dd5188bb6b9596a3d2dfd4e5dd73e76792eaaeeef61f'},
  {id: 'aeropuerto-alicante', name: 'Aeroport d’Alacant-Elx', group: 'Comunitat Valenciana', lat: 38.284924, lon: -0.5622132, slug: 'aeropuerto-de-alicante-elche_espa%c3%b1a_6255112', embedKey: 'b572aafefc690d14', sig: '10ed822a7087eb985024072a12e275b8aab2c9ecfdfd5e4b045c4871174fecf9'},

  {id: 'aeropuerto-zaragoza', name: 'Aeropuerto de Zaragoza', group: 'Zaragoza', lat: 41.662242, lon: -1.0231211, slug: 'aeropuerto-de-zaragoza_espa%c3%b1a_6301769', embedKey: '6e727e7e18d2f08e', sig: 'd5fbb87382fc3fd480c11e2609bef66dbf9c67e3ac96b0544a75e7d00a52ce46'},

  {id: 'madrid-barajas', name: 'Aeropuerto Adolfo Suárez Madrid-Barajas', group: 'Madrid', lat: 40.4940031, lon: -3.5623975, slug: 'aeropuerto-de-madrid-barajas_espa%c3%b1a_6299345', embedKey: '55eedbe3041588c6', sig: '607bcab49ec65739e31980ce57887652ede0e4f602523f956819eb2bccefac83'},

  {id: 'puente-congosto', name: 'Puente del Congosto', group: 'Salamanca', lat: 40.4881346, lon: -5.5282659, slug: 'puente-del-congosto_espa%c3%b1a_3112745', embedKey: 'f1acd0753218c2e4', sig: '7648703ca35c91c18b8e8496a542194871e1a11eab32c93fb19196d8e1ea3c2b'},
  {id: 'aeropuerto-salamanca', name: 'Aeropuerto de Salamanca', group: 'Salamanca', lat: 40.9521, lon: -5.5019, slug: 'aeropuerto-de-salamanca_espa%c3%b1a_6299354', embedKey: '981b44d314674378', sig: '29f5c2709fb8be47d4f632686d662fbb08ca37108c0785fcc9369657148c2b16'},
  {id: 'guijuelo', name: 'Guijuelo', group: 'Salamanca', lat: 40.5581474, lon: -5.6722287, slug: 'guijuelo_espa%c3%b1a_3120963', embedKey: '669ead3586acda9b', sig: 'a8bda811a86da85b02067fb7f317cc34d22747ce4b5894ddb161c31e8d874c18'},
  {id: 'bejar', name: 'Béjar', group: 'Salamanca', lat: 40.3871165, lon: -5.7642172, slug: 'b%c3%a9jar_espa%c3%b1a_3128382', embedKey: '3eb79741bc3a9bad', sig: 'b2a5028da8f2eebcee981a91db1206ff73a2315da861970ada1be3d48602869f'},

  {id: 'avila', name: 'Ávila', group: 'Ávila', lat: 40.6553253, lon: -4.6885452, slug: '%c3%81vila_espa%c3%b1a_3129136', embedKey: '305b1a5b71f9e830', sig: 'b1d87a2cbfa73e590b748df9e41cdca9c24917d629ef4aed2dd4c4963af9ca10'},
  {id: 'piedrahita', name: 'Piedrahíta', group: 'Ávila', lat: 40.46520690000001, lon: -5.3272431, slug: 'piedrahita_espa%c3%b1a_3113596', embedKey: 'a9a9665c277023d1', sig: 'ca02b6c5268f4c784a577b030ede5e8909dd542afc8d0ae519e590b9db136b95'},
  {id: 'el-barco-avila', name: 'El Barco de Ávila', group: 'Ávila', lat: 40.3569063, lon: -5.5236746, slug: 'el-barco-de-%c3%81vila_espa%c3%b1a_3123659', embedKey: '4ad3cd77978a1357', sig: '361343f4bd410680ddd7430e6ee2b726eeb4ecda1372f064b17304592e2e3acd'},

  {id: 'amsterdam', name: 'Ámsterdam', group: 'Países Bajos', lat: 52.3675734, lon: 4.9041389, slug: '%c3%81msterdam_holanda_2759794', embedKey: 'e1eed71f2819f6d4', sig: '3b93661838443f2dd7e0924c0a21bf356d2a459cfaf3bf219fc3724b3769c821'},
  {id: 'zandvoort', name: 'Zandvoort', group: 'Países Bajos', lat: 52.3711487, lon: 4.533355, slug: 'zandvoort_holanda_2744042', embedKey: '035e14f41014f45a', sig: '35441a628ed2eea9897472551d520c996244038178722dfa5d7932245690b003'}
];

function buildMeteoblueUrl(location) {
  return `${METEOBLUE_BASE_CONFIG.baseUrl}${location.slug}?${METEOBLUE_BASE_CONFIG.params}&user_key=${METEOBLUE_BASE_CONFIG.userKey}&embed_key=${location.embedKey}&sig=${location.sig}`;
}


function initMeteoblueLocationSelect() {
  const selectEl = document.getElementById('meteoblueLocationSelect');
  if (!selectEl || !Array.isArray(METEOBLUE_LOCATIONS)) return;

  const previousSelection = selectEl.value;
  selectEl.innerHTML = '';

  const groups = new Map();

  METEOBLUE_LOCATIONS.forEach((loc) => {
    if (!groups.has(loc.group)) {
      const optgroup = document.createElement('optgroup');
      optgroup.label = loc.group;
      groups.set(loc.group, optgroup);
      selectEl.appendChild(optgroup);
    }

    const option = document.createElement('option');
    option.value = loc.id;
    option.textContent = loc.name;

    groups.get(loc.group).appendChild(option);
  });

  if (METEOBLUE_LOCATIONS.some((loc) => loc.id === previousSelection)) {
    selectEl.value = previousSelection;
  } else if (METEOBLUE_LOCATIONS.length > 0) {
    selectEl.value = METEOBLUE_LOCATIONS[0].id;
  }
}

let pendingMeteoblueLocation = null;

function applyMeteoblueLocation(location) {
  const selectEl = document.getElementById('meteoblueLocationSelect');
  if (!location) return;

  if (selectEl) selectEl.value = location.id;
  pendingMeteoblueLocation = location;

  const tabVisible = document
    .getElementById('tab-meteoblue')
    ?.classList.contains('active');
  if (!tabVisible) return;

  const iframeEl = document.querySelector('#tab-meteoblue iframe');
  if (!iframeEl) return;

  const url = buildMeteoblueUrl(location);
  requestAnimationFrame(() =>
    requestAnimationFrame(() => { iframeEl.src = url; })
  );
}

function getDistanceKm(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const r = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);

  return r * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function syncNearestMeteoblueLocation(lat, lon) {
  if (!Array.isArray(METEOBLUE_LOCATIONS) || METEOBLUE_LOCATIONS.length === 0) {
    return null;
  }

  let nearest = METEOBLUE_LOCATIONS[0];
  let minDist = getDistanceKm(lat, lon, nearest.lat, nearest.lon);

  for (let i = 1; i < METEOBLUE_LOCATIONS.length; i++) {
    const item = METEOBLUE_LOCATIONS[i];
    const dist = getDistanceKm(lat, lon, item.lat, item.lon);

    if (dist < minDist) {
      minDist = dist;
      nearest = item;
    }
  }

  applyMeteoblueLocation(nearest);

  return nearest;
}

document.getElementById('meteoblueLocationSelect')?.addEventListener('change', (e) => {
  const selected = METEOBLUE_LOCATIONS.find(
    (loc) => loc.id === e.target.value
  );

  if (selected) {
    applyMeteoblueLocation(selected);
  }
});

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const targetTab = btn.dataset.tab;

    document.querySelectorAll('.tab-btn').forEach((b) => {
      b.classList.remove('active');
    });

    document.querySelectorAll('.tab-panel').forEach((p) => {
      p.classList.remove('active');
    });

    btn.classList.add('active');

    const targetPanel = document.getElementById(`tab-${targetTab}`);
    targetPanel?.classList.add('active');

    if (targetTab === 'meteoblue') {
      const selectEl = document.getElementById('meteoblueLocationSelect');

      const selectedLocation = METEOBLUE_LOCATIONS.find(
        (loc) => loc.id === selectEl?.value
      ) || METEOBLUE_LOCATIONS[0];

      applyMeteoblueLocation(selectedLocation);
    }
  });
});

initMeteoblueLocationSelect();

if (METEOBLUE_LOCATIONS.length > 0) {
  applyMeteoblueLocation(METEOBLUE_LOCATIONS[0]);
}