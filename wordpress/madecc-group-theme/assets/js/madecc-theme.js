(function () {
  var toggle = document.querySelector('.mdcc-nav-toggle');
  var nav = document.getElementById('madecc-primary-nav');
  if (toggle && nav) {
    toggle.addEventListener('click', function () {
      var open = nav.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }
})();
